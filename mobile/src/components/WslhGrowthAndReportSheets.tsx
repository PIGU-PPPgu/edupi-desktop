import React, { useMemo, useState } from 'react';
import { Alert, Linking, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { wslhApi } from '@/api/wslh/client';
import {
  useWslhBatchConfirmGrowthReviewsMutation,
  useWslhCancelGrowthReportMutation,
  useWslhClassReportsQuery,
  useWslhConfirmGrowthReviewMutation,
  useWslhCreateGrowthReportMutation,
  useWslhGrowthFilesQuery,
  useWslhGrowthPreflightQuery,
  useWslhGrowthReportsQuery,
  useWslhGrowthReviewsQuery,
  useWslhProcessGrowthReportMutation,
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
  ListFoldFooter,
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
  usePaginatedList,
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
  const { activeClassId, activeClassName } = useWslhSession();

  const [selectedJob, setSelectedJob] = useState<WslhGrowthReportJob | null>(null);
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'pending'>('all');
  const [editingItem, setEditingItem] = useState<WslhGrowthReviewItem | null>(null);
  const [editSummary, setEditSummary] = useState('');
  const [editStrengths, setEditStrengths] = useState('');
  const [editNextSteps, setEditNextSteps] = useState('');

  const jobsQuery = useWslhGrowthReportsQuery(visible);
  const preflightQuery = useWslhGrowthPreflightQuery(visible && preflightOpen);
  const activeJobId = selectedJob?.jobId || null;
  const isJobReady = selectedJob?.status === 'published' || selectedJob?.status === 'ready';
  const reviewsQuery = useWslhGrowthReviewsQuery(activeJobId, visible && Boolean(activeJobId));
  const filesQuery = useWslhGrowthFilesQuery(activeJobId, visible && Boolean(activeJobId) && isJobReady);

  const createJobMutation = useWslhCreateGrowthReportMutation();
  const processJobMutation = useWslhProcessGrowthReportMutation();
  const cancelJobMutation = useWslhCancelGrowthReportMutation();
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

  const pagedReviews = usePaginatedList(filteredReviews, {
    initialSize: 10,
    pageSize: 10,
    resetKey: `${activeJobId || ''}-${filterMode}-${search}`,
  });

  const filesByStudentId = useMemo(() => {
    const m = new Map<string, { sent: boolean; filename?: string }>();
    for (const f of filesQuery.data ?? []) {
      m.set(f.studentId, {
        sent: Boolean(f.teacherConfirmedSentAt) || Boolean(sentIds[f.studentId]),
        filename: f.filename,
      });
    }
    return m;
  }, [filesQuery.data, sentIds]);

  const handleCreateAndProcessJob = async () => {
    if (createJobMutation.isPending || processJobMutation.isPending) return;
    try {
      const created = await createJobMutation.mutateAsync(undefined);
      setSelectedJob(created);
      triggerSuccessHaptic();
      showToast('已创建成长档案任务，开始汇聚记录…', 'info');
      const processed = await processJobMutation.mutateAsync({ jobId: created.jobId });
      setSelectedJob(processed);
      showToast('档案初稿已生成，请逐生核对', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '创建成长档案失败', 'error');
    }
  };

  const handleOpenPdf = async (
    kind: 'draft' | 'combined' | 'bundle' | 'student',
    studentId?: string,
  ) => {
    if (!activeJobId || downloadingKey) return;
    const key = `${kind}:${studentId || 'all'}`;
    setDownloadingKey(key);
    try {
      const res =
        kind === 'draft'
          ? await wslhApi.growthReport.draft(activeJobId, activeClassId)
          : await wslhApi.growthReport.download({
              classId: activeClassId,
              jobId: activeJobId,
              kind,
              studentId,
            });
      if (!res?.url) {
        showToast('暂未获取到可下载链接，请稍后重试', 'warning');
        return;
      }
      if (kind === 'student' && studentId) {
        void wslhApi.growthReport
          .markDeliveryInvoked({ classId: activeClassId, jobId: activeJobId, studentId })
          .catch(() => {});
      }
      await Linking.openURL(res.url);
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '获取 PDF 失败', 'error');
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleMarkSent = async (studentId: string, studentName: string) => {
    if (!activeJobId) return;
    try {
      await wslhApi.growthReport.confirmDeliverySent({
        classId: activeClassId,
        jobId: activeJobId,
        studentId,
      });
      setSentIds((prev) => ({ ...prev, [studentId]: true }));
      triggerSuccessHaptic();
      showToast(`已标记「${studentName}」档案已发送`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '标记失败', 'error');
    }
  };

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

            {/* Primary Batch Action, Processing, PDF Export or Publish Action */}
            {isJobReady ? (
              <Card variant="tinted" style={{ gap: 8 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  本批次成长档案已就绪，可直接导出整班 PDF / ZIP 或逐生下载发送。
                </Text>
                <View style={styles.inlineBtns}>
                  <Button
                    title={downloadingKey === 'combined:all' ? '获取中…' : '整班 PDF'}
                    icon="doc.richtext"
                    size="sm"
                    disabled={Boolean(downloadingKey)}
                    onPress={() => void handleOpenPdf('combined')}
                  />
                  <Button
                    title={downloadingKey === 'bundle:all' ? '获取中…' : '打包 ZIP'}
                    icon="archivebox"
                    size="sm"
                    variant="secondary"
                    disabled={Boolean(downloadingKey)}
                    onPress={() => void handleOpenPdf('bundle')}
                  />
                </View>
              </Card>
            ) : selectedJob.status === 'queued' ||
              selectedJob.status === 'snapshotting' ||
              selectedJob.status === 'rendering' ||
              selectedJob.status === 'failed' ? (
              <Card variant="tinted" style={{ gap: 8 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  当前状态：{selectedJob.status}
                  {typeof selectedJob.progress === 'number' ? `（${Math.round(selectedJob.progress)}%）` : ''}
                </Text>
                <View style={styles.inlineBtns}>
                  <Button
                    title={processJobMutation.isPending ? '处理中…' : '继续生成'}
                    size="sm"
                    disabled={processJobMutation.isPending}
                    onPress={() =>
                      void processJobMutation
                        .mutateAsync({ jobId: selectedJob.jobId, resume: true })
                        .then((next) => setSelectedJob(next))
                        .catch((err) => showToast(err instanceof Error ? err.message : '继续生成失败', 'error'))
                    }
                  />
                  <Button
                    title="取消任务"
                    size="sm"
                    variant="secondary"
                    disabled={cancelJobMutation.isPending}
                    onPress={() =>
                      void cancelJobMutation
                        .mutateAsync(selectedJob.jobId)
                        .then(() => {
                          showToast('已取消任务', 'info');
                          setSelectedJob(null);
                        })
                        .catch((err) => showToast(err instanceof Error ? err.message : '取消失败', 'error'))
                    }
                  />
                </View>
              </Card>
            ) : stats.pending === 0 && stats.total > 0 ? (
              <View style={{ gap: 8 }}>
                <TactilePushButton
                  title={publishMutation.isPending ? '正在发布…' : '全员已确认 · 发布成长档案'}
                  icon="paperplane.fill"
                  loading={publishMutation.isPending}
                  onPress={handlePublishJob}
                />
                <Button
                  title={downloadingKey === 'draft:all' ? '生成草稿中…' : '预览水印草稿 PDF'}
                  icon="doc.text"
                  size="sm"
                  variant="secondary"
                  disabled={Boolean(downloadingKey)}
                  onPress={() => void handleOpenPdf('draft')}
                />
              </View>
            ) : stats.pending > 0 ? (
              <View style={{ gap: 8 }}>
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
                <Button
                  title={downloadingKey === 'draft:all' ? '生成草稿中…' : '预览草稿 PDF'}
                  icon="doc.text"
                  size="sm"
                  variant="secondary"
                  disabled={Boolean(downloadingKey)}
                  onPress={() => void handleOpenPdf('draft')}
                />
              </View>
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
                {pagedReviews.visibleItems.map((item) => {
                  const meta = reviewStatusMeta(item.status);
                  const isAi = item.originalEvaluation?.source === 'ai';
                  const fileInfo = filesByStudentId.get(item.studentId);
                  return (
                    <Card key={item.studentId}>
                      <View style={{ gap: 8 }}>
                        <View style={styles.rowBetween}>
                          <Text style={[typography.headline, { color: colors.text, flex: 1 }]}>
                            {item.studentName}
                            {item.studentNo ? `  #${item.studentNo}` : ''}
                          </Text>
                          {isAi ? <Pill label="AI 生成" tone="neutral" /> : null}
                          {fileInfo?.sent ? <Pill label="已发送" tone="success" /> : null}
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
                            title="复制文案"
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
                          {isJobReady ? (
                            <>
                              <Button
                                title={
                                  downloadingKey === `student:${item.studentId}` ? '获取…' : '单生 PDF'
                                }
                                size="sm"
                                variant="secondary"
                                disabled={Boolean(downloadingKey)}
                                onPress={() => void handleOpenPdf('student', item.studentId)}
                              />
                              {!fileInfo?.sent ? (
                                <Button
                                  title="标记已发"
                                  size="sm"
                                  variant="secondary"
                                  onPress={() => void handleMarkSent(item.studentId, item.studentName)}
                                />
                              ) : null}
                            </>
                          ) : null}
                        </View>
                      </View>
                    </Card>
                  );
                })}
                <ListFoldFooter
                  totalCount={pagedReviews.totalCount}
                  visibleCount={pagedReviews.visibleCount}
                  initialSize={pagedReviews.initialSize}
                  nextStep={pagedReviews.nextStep}
                  hasMore={pagedReviews.hasMore}
                  canCollapse={pagedReviews.canCollapse}
                  currentPage={pagedReviews.currentPage}
                  totalPages={pagedReviews.totalPages}
                  unitLabel="份"
                  onLoadMore={pagedReviews.nextPage}
                  onCollapse={pagedReviews.prevPage}
                  onPageChange={pagedReviews.goToPage}
                />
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
        ) : (
          <View style={{ gap: spacing.md }}>
            <View style={styles.inlineBtns}>
              <Button
                title={
                  createJobMutation.isPending || processJobMutation.isPending
                    ? '正在生成…'
                    : '新建成长档案'
                }
                icon="plus"
                size="sm"
                disabled={createJobMutation.isPending || processJobMutation.isPending}
                onPress={() => void handleCreateAndProcessJob()}
              />
              <Button
                title={preflightOpen ? '收起完整度预检' : '6 维素材预检'}
                icon="checklist"
                size="sm"
                variant="secondary"
                onPress={() => {
                  triggerLightHaptic();
                  setPreflightOpen((v) => !v);
                }}
              />
            </View>

            {preflightOpen ? (
              preflightQuery.isLoading ? (
                <SkeletonCard lines={2} />
              ) : preflightQuery.data ? (
                <Card variant="tinted" style={{ gap: 6 }}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                    {preflightQuery.data.term?.label || preflightQuery.data.term?.name || '本学期'} · 素材预检（共{' '}
                    {preflightQuery.data.summary.total} 人）
                  </Text>
                  <View style={styles.inlineBtns}>
                    <Pill label={`完整 ${preflightQuery.data.summary.complete}`} tone="success" />
                    <Pill label={`建议补充 ${preflightQuery.data.summary.suggested}`} tone="neutral" />
                    <Pill label={`偏少 ${preflightQuery.data.summary.sparse}`} tone="warning" />
                  </View>
                </Card>
              ) : (
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  暂未获取到预检数据
                </Text>
              )
            ) : null}

            {jobs.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title="学期成长档案批次" />
                <GroupedList variant="flat" footer="点开任意批次可逐生审阅、修订、批量确认、发布与导出 PDF。">
                  {jobs.map((job) => {
                    const jid = job.jobId;
                    const confirmed = job.confirmedCount ?? 0;
                    const total = job.studentCount ?? 0;
                    const isPublished = job.status === 'published' || job.status === 'ready';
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
                            label={isPublished ? '已就绪' : job.status === 'failed' ? '失败' : '待审阅'}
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
                message="点击上方「新建成长档案」即可汇聚本班记录生成学期档案，或先做 6 维素材预检。"
              />
            )}
          </View>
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
