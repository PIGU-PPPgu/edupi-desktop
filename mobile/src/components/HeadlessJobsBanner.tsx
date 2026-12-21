// M125 (P2): Compact Live Banner for Headless Background Jobs
// Lets teachers watch background PDF/Word generation finish and open/print in 1 tap
// without ever jumping into `/chat`.

import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { previewLocalFile } from 'edupi-duplex-audio';
import {
  retryOrConvertHeadlessJob,
  triggerHeadlessJob,
  useHeadlessJobs,
  type HeadlessJobKind,
  type HeadlessJobView,
} from '@/api/headlessJobs';
import { downloadFileToCacheWithRefresh } from '@/components/ChatFileCard';
import { useTheme } from '@/theme';
import {
  BreathingDot,
  Card,
  Pill,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { exportArtifactPdfAndShare } from '@/utils/artifactExport';
import type { GeneratedFileCardItem } from '@/utils/chatFileBlocks';
import {
  removeOfflineOutboxItem,
  retryOfflineOutboxItem,
} from '@/utils/offlineOutbox';

function inferRenderKindForAutoDraft(job: HeadlessJobView): HeadlessJobKind {
  if (job.job_kind === 'classroom_recording_reviewed') return 'layered_homework';
  if (job.job_kind === 'score_sheet_committed') return 'lecture_plan';
  return 'generate_doc';
}

function toFileCardItem(job: HeadlessJobView): GeneratedFileCardItem | null {
  const d = job.deliverable;
  if (!d) return null;
  return {
    id: d.artifact_id || job.run_id,
    file_kind: d.format === 'docx' ? 'word' : d.format === 'pdf' ? 'pdf' : 'other',
    mime_type:
      d.mime_type ||
      (d.format === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf'),
    title: d.title || job.title,
    file_name: d.file_name || 'document.pdf',
    storage_path: d.storage_path || '',
    signed_url: d.signed_url || '',
    size_bytes: d.size_bytes || 0,
  };
}

export function HeadlessJobsBanner({ workspaceId }: { workspaceId: string | null }) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { visibleJobs, dismiss } = useHeadlessJobs(workspaceId);
  const [busyRunId, setBusyRunId] = useState<string | null>(null);

  if (!workspaceId || visibleJobs.length === 0) return null;

  // Show at most 2 most recent active/completed headless jobs cleanly
  const shown = visibleJobs.slice(0, 2);

  async function handleOpen(job: HeadlessJobView, mode: 'preview' | 'print' | 'share') {
    const fileItem = toFileCardItem(job);
    if (!fileItem || (!fileItem.storage_path && !fileItem.signed_url)) {
      const mdBody = (job.deliverable?.preview_excerpt || '').trim();
      if (!mdBody) {
        showToast('草稿摘要为空，请点击「一键排版」生成完整文档');
        return;
      }
      setBusyRunId(job.run_id);
      try {
        await exportArtifactPdfAndShare({
          title: job.title,
          subtitle: [job.class_name, job.subject].filter(Boolean).join(' · ') || '后台自动备稿',
          markdown: mdBody,
        });
        triggerSuccessHaptic();
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '本地导出 PDF 失败，请稍后重试');
      } finally {
        setBusyRunId(null);
      }
      return;
    }
    setBusyRunId(job.run_id);
    try {
      const { localUri } = await downloadFileToCacheWithRefresh(fileItem, workspaceId);
      if (mode === 'print') {
        await Print.printAsync({ uri: localUri });
      } else if (mode === 'share') {
        await Sharing.shareAsync(localUri);
      } else {
        await previewLocalFile(localUri);
      }
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '打开文档失败，请稍后重试');
    } finally {
      setBusyRunId(null);
    }
  }

  async function handlePromoteAutoDraft(
    job: HeadlessJobView,
    format: 'latex_pdf' | 'word_docx',
  ) {
    if (!workspaceId || busyRunId) return;
    setBusyRunId(job.run_id);
    try {
      const cleanTitle = job.title.replace(/^(?:自动备好：|课后分层作业草稿：|成绩讲评提纲草稿：|材料收齐提醒草稿：)/u, '').trim() || job.title;
      const excerpt = (job.deliverable?.preview_excerpt || '').trim();
      await triggerHeadlessJob({
        workspaceId,
        jobKind: inferRenderKindForAutoDraft(job),
        title: cleanTitle,
        className: job.class_name || undefined,
        subject: job.subject || undefined,
        format,
        prompt: [
          `请将后台自动准备好的教学草稿整理并正式排版为可打印的${format === 'word_docx' ? ' Word 文档' : ' PDF 文档'}：`,
          `主题：${cleanTitle}`,
          job.class_name ? `班级：${job.class_name}` : '',
          job.subject ? `学科：${job.subject}` : '',
          excerpt ? `自动摘录要点：\n${excerpt}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      });
      dismiss(job.run_id);
      triggerSuccessHaptic();
      showToast(
        `已提交后台正式排版（${format === 'word_docx' ? 'Word' : 'PDF'}），完成后可直接预览打印`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '提交排版失败，请稍后重试', 'error');
    } finally {
      setBusyRunId(null);
    }
  }

  async function handleRetryOrConvert(
    job: HeadlessJobView,
    targetFormat?: 'latex_pdf' | 'word_docx' | null,
  ) {
    if (!workspaceId || busyRunId) return;
    setBusyRunId(job.run_id);
    try {
      await retryOrConvertHeadlessJob({
        workspaceId,
        runId: job.run_id,
        targetFormat: targetFormat ?? null,
      });
      if (!targetFormat) {
        dismiss(job.run_id);
      }
      triggerSuccessHaptic();
      showToast(
        targetFormat === 'word_docx'
          ? '已按原稿提交转为可编辑 Word，完成后直接预览'
          : targetFormat === 'latex_pdf'
            ? '已按原稿提交转为印刷 PDF，完成后直接打印'
            : '已重新提交后台生成，稍候即可查看成稿',
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '提交重试失败，请稍后重试', 'error');
    } finally {
      setBusyRunId(null);
    }
  }

  return (
    <View style={{ gap: spacing.xs }}>
      {shown.map((job) => {
        const isOfflineQueued = job.offlineQueued === true;
        const isRunning = !isOfflineQueued && (job.status === 'queued' || job.status === 'running');
        const isFailed = !isOfflineQueued && job.status === 'failed';
        const hasRemoteFile = Boolean(
          job.deliverable && (job.deliverable.storage_path || job.deliverable.signed_url),
        );
        const isAutoDraft =
          !isOfflineQueued &&
          job.status === 'completed' &&
          Boolean(job.deliverable) &&
          (job.capability_id.startsWith('auto:') ||
            (!hasRemoteFile && job.deliverable?.ready_for_one_tap_render === true));
        const isReady = !isOfflineQueued && job.status === 'completed' && Boolean(job.deliverable) && !isAutoDraft;
        const isBusy = busyRunId === job.run_id;
        if (isRunning) {
          return (
            <View
              key={job.run_id}
              style={[
                styles.compactRunningPill,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.accentBorder,
                  borderRadius: radii.md,
                },
              ]}>
              <BreathingDot color={colors.accent} size={6} />
              <Text
                numberOfLines={1}
                style={[typography.caption1, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                {job.title}
              </Text>
              <Pill label="后台生成中" tone="accent" size="sm" />
            </View>
          );
        }

        return (
          <Card key={job.run_id} variant="elevated" padding="sm">
            <View style={{ gap: 8 }}>
              <View style={styles.topRow}>
                <View style={styles.titleWrap}>
                  <SymbolIcon
                    name={
                      isOfflineQueued
                        ? 'icloud.and.arrow.up'
                        : isFailed
                          ? 'exclamationmark.triangle.fill'
                          : isAutoDraft
                            ? 'sparkles'
                            : 'doc.richtext'
                    }
                    size={16}
                    color={isFailed ? colors.danger : isOfflineQueued ? colors.warning : colors.accent}
                  />
                  <Text
                    numberOfLines={1}
                    style={[typography.footnote, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                    {job.title}
                  </Text>
                </View>
                <View style={styles.rightWrap}>
                  <Pill
                    label={
                      isOfflineQueued
                        ? '弱网待发'
                        : isFailed
                          ? '生成失败'
                          : isAutoDraft
                            ? '自动草稿'
                            : '已备好'
                    }
                    tone={
                      isOfflineQueued
                        ? 'warning'
                        : isFailed
                          ? 'danger'
                          : isReady
                            ? 'success'
                            : 'accent'
                    }
                    size="sm"
                  />
                  {!isOfflineQueued ? (
                    <Pressable
                      hitSlop={8}
                      accessibilityLabel="关闭提示"
                      onPress={() => {
                        triggerLightHaptic();
                        dismiss(job.run_id);
                      }}>
                      <SymbolIcon name="xmark" size={12} color={colors.textDim} />
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {isOfflineQueued ? (
                <View style={{ gap: 8 }}>
                  <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                    当前弱网，已自动存入离线队列，恢复联网后将自动提交后台排版。
                  </Text>
                  <View style={styles.actionRow}>
                    <Pressable
                      disabled={isBusy || !job.offlineOutboxId}
                      onPress={() => {
                        if (!job.offlineOutboxId) return;
                        triggerLightHaptic();
                        setBusyRunId(job.run_id);
                        void retryOfflineOutboxItem(job.offlineOutboxId)
                          .then((res) => {
                            if (res.ok) {
                              triggerSuccessHaptic();
                              showToast('已连网提交后台生成，稍候即可预览打印', 'success');
                            } else {
                              triggerErrorHaptic();
                              showToast(res.error || '网络仍不稳定，已保留在待发队列', 'warning');
                            }
                          })
                          .finally(() => setBusyRunId(null));
                      }}
                      style={[
                        styles.actionPill,
                        {
                          backgroundColor: colors.accentSoft,
                          borderColor: colors.accent,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <SymbolIcon name="arrow.clockwise" size={12} color={colors.accent} />
                      <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                        {isBusy ? '尝试中…' : '立即重试'}
                      </Text>
                    </Pressable>
                    {job.offlineOutboxId ? (
                      <Pressable
                        disabled={isBusy}
                        onPress={() => {
                          triggerLightHaptic();
                          removeOfflineOutboxItem(job.offlineOutboxId!);
                          showToast('已从离线待发队列移除');
                        }}
                        style={[
                          styles.actionPill,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.border,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                          取消排队
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              ) : isFailed ? (
                <View style={{ gap: 8 }}>
                  <Text style={[typography.caption2, { color: colors.danger }]}>
                    {job.error_message || '云端排版服务波动，请稍后重试'}
                  </Text>
                  <View style={styles.actionRow}>
                    <Pressable
                      disabled={isBusy}
                      onPress={() => void handleRetryOrConvert(job, null)}
                      style={[
                        styles.actionPill,
                        {
                          backgroundColor: colors.accentSoft,
                          borderColor: colors.accent,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <SymbolIcon name="arrow.clockwise" size={12} color={colors.accent} />
                      <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                        {isBusy ? '提交中…' : '重新生成'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : isAutoDraft ? (
                <View style={{ gap: 8 }}>
                  {job.deliverable?.preview_excerpt ? (
                    <Text
                      numberOfLines={2}
                      style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                      {job.deliverable.preview_excerpt}
                    </Text>
                  ) : null}
                  <View style={styles.actionRow}>
                    <Pressable
                      disabled={isBusy}
                      onPress={() => void handlePromoteAutoDraft(job, 'latex_pdf')}
                      style={[
                        styles.actionPill,
                        {
                          backgroundColor: colors.accentSoft,
                          borderColor: colors.accent,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <SymbolIcon name="doc.richtext" size={12} color={colors.accent} />
                      <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                        {isBusy ? '提交中…' : '一键排 PDF'}
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={isBusy}
                      onPress={() => void handlePromoteAutoDraft(job, 'word_docx')}
                      style={[
                        styles.actionPill,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <SymbolIcon name="doc.text" size={12} color={colors.text} />
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        排 Word
                      </Text>
                    </Pressable>
                    {job.deliverable?.preview_excerpt ? (
                      <Pressable
                        disabled={isBusy}
                        onPress={() => void handleOpen(job, 'share')}
                        style={[
                          styles.actionPill,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.border,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        <SymbolIcon name="square.and.arrow.up" size={12} color={colors.text} />
                        <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                          导出摘要
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              ) : isReady ? (
                <View style={styles.actionRow}>
                  <Pressable
                    disabled={isBusy}
                    onPress={() => void handleOpen(job, 'preview')}
                    style={[
                      styles.actionPill,
                      {
                        backgroundColor: colors.accentSoft,
                        borderColor: colors.accent,
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <SymbolIcon name="eye" size={12} color={colors.accent} />
                    <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                      {isBusy ? '加载中…' : hasRemoteFile ? '预览文件' : '导出 PDF'}
                    </Text>
                  </Pressable>
                  {hasRemoteFile && job.deliverable?.format === 'pdf' ? (
                    <Pressable
                      disabled={isBusy}
                      onPress={() => void handleOpen(job, 'print')}
                      style={[
                        styles.actionPill,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <SymbolIcon name="printer" size={12} color={colors.text} />
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        隔空打印
                      </Text>
                    </Pressable>
                  ) : null}
                  {hasRemoteFile &&
                  (job.deliverable?.format === 'pdf' || job.deliverable?.format === 'docx') ? (
                    <Pressable
                      disabled={isBusy}
                      onPress={() =>
                        void handleRetryOrConvert(
                          job,
                          job.deliverable?.format === 'pdf' ? 'word_docx' : 'latex_pdf',
                        )
                      }
                      style={[
                        styles.actionPill,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <SymbolIcon name="arrow.triangle.2.circlepath" size={12} color={colors.text} />
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        {job.deliverable?.format === 'pdf' ? '转 Word' : '转 PDF'}
                      </Text>
                    </Pressable>
                  ) : null}
                  {hasRemoteFile ? (
                    <Pressable
                      disabled={isBusy}
                      onPress={() => void handleOpen(job, 'share')}
                      style={[
                        styles.actionPill,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <SymbolIcon name="square.and.arrow.up" size={12} color={colors.text} />
                      <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                        转发
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  compactRunningPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  rightWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
