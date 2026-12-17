// M125 (P2): Compact Live Banner for Headless Background Jobs
// Lets teachers watch background PDF/Word generation finish and open/print in 1 tap
// without ever jumping into `/chat`.

import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { previewLocalFile } from 'edupi-duplex-audio';
import {
  useHeadlessJobs,
  type HeadlessJobView,
} from '@/api/headlessJobs';
import { downloadFileToCacheWithRefresh } from '@/components/ChatFileCard';
import { useTheme } from '@/theme';
import {
  Card,
  Pill,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import type { GeneratedFileCardItem } from '@/utils/chatFileBlocks';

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
      showToast('文档摘要已保存至材料区，暂未生成独立可打印附件');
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

  return (
    <View style={{ gap: spacing.xs }}>
      {shown.map((job) => {
        const isRunning = job.status === 'queued' || job.status === 'running';
        const isFailed = job.status === 'failed';
        const isReady = job.status === 'completed' && Boolean(job.deliverable);
        const isBusy = busyRunId === job.run_id;
        return (
          <Card key={job.run_id} variant="elevated" padding="sm">
            <View style={{ gap: 8 }}>
              <View style={styles.topRow}>
                <View style={styles.titleWrap}>
                  {isRunning ? (
                    <ActivityIndicator size="small" color={colors.accent} />
                  ) : (
                    <SymbolIcon
                      name={isFailed ? 'exclamationmark.triangle.fill' : 'doc.richtext'}
                      size={16}
                      color={isFailed ? colors.danger : colors.accent}
                    />
                  )}
                  <Text
                    numberOfLines={1}
                    style={[typography.footnote, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                    {job.title}
                  </Text>
                </View>
                <View style={styles.rightWrap}>
                  <Pill
                    label={isRunning ? '后台生成中' : isFailed ? '生成失败' : '已备好'}
                    tone={isFailed ? 'danger' : isReady ? 'success' : 'accent'}
                    size="sm"
                  />
                  {!isRunning ? (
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

              {isRunning ? (
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  正在后台自动成稿并排版，无需进入对话等待，做好后可直接预览或打印。
                </Text>
              ) : isFailed ? (
                <Text style={[typography.caption2, { color: colors.danger }]}>
                  {job.error_message || '云端排版服务波动，请稍后重试'}
                </Text>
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
                      {isBusy ? '加载中…' : '预览文件'}
                    </Text>
                  </Pressable>
                  {job.deliverable?.format === 'pdf' ? (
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
