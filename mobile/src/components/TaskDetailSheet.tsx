import { type Href, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { type ArtifactRecord, type MobileTask, type TaskStage } from '@/api';
import { ChatFileCardGroup } from '@/components/ChatFileCard';
import {
  useArtifactsQuery,
  useDeleteTaskMutation,
  useMoveTaskStageMutation,
  useUpdateTaskMutation,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  GroupedList,
  MarkdownText,
  Pill,
  Row,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { exportArtifactPdfAndShare, printArtifactDocument } from '@/utils/artifactExport';
import { artifactToGeneratedFile, getFileKindVisual } from '@/utils/chatFileBlocks';
import { formatShortDate } from '@/utils/date';
import { scheduleTaskReminder } from '@/utils/notifications';

const STAGES: readonly { key: TaskStage; label: string }[] = [
  { key: 'todo', label: '待开始' },
  { key: 'progress', label: '进行中' },
  { key: 'review', label: '待确认' },
  { key: 'done', label: '已完成' },
];

export function nextTaskStage(current: string): TaskStage {
  switch (current) {
    case 'todo':
      return 'progress';
    case 'progress':
      return 'review';
    case 'review':
      return 'done';
    default:
      return 'todo';
  }
}

export function nextStageActionLabel(current: string): string {
  switch (current) {
    case 'todo':
      return '开始进行';
    case 'progress':
      return '提交待确认';
    case 'review':
      return '确认完成';
    default:
      return '重新开启';
  }
}

function artifactReadableNotes(artifact: ArtifactRecord): string {
  const obj = artifact.artifact || {};
  for (const key of ['content', 'markdown', 'preview_text', 'body', 'summary', 'text']) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

function artifactPreviewText(artifact: ArtifactRecord): string {
  const notes = artifactReadableNotes(artifact);
  if (notes) return notes;
  return artifact.relative_path ? `路径：${artifact.relative_path}` : '暂无正文预览。';
}

interface TaskDetailSheetProps {
  task: MobileTask | null;
  onClose: () => void;
}

export function TaskDetailSheet({ task, onClose }: TaskDetailSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const router = useRouter();
  const moveMutation = useMoveTaskStageMutation();
  const updateMutation = useUpdateTaskMutation();
  const deleteMutation = useDeleteTaskMutation();
  const artifactsQuery = useArtifactsQuery(task?.task_id, Boolean(task));

  const [reminding, setReminding] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [dueInput, setDueInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [viewingArtifact, setViewingArtifact] = useState<ArtifactRecord | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const editing = Boolean(task && editingTaskId === task.task_id);

  const beginEdit = () => {
    if (!task) return;
    setTitleInput(task.title || '');
    setDueInput(task.due_date || '');
    setNoteInput(task.note || '');
    setEditingTaskId(task.task_id);
  };

  const handleSetReminder = async () => {
    if (!task || !workspaceId || reminding) return;
    setReminding(true);
    try {
      const res = await scheduleTaskReminder({ workspaceId, task, delaySeconds: 8 });
      if (res.deduplicated) {
        showToast('该事项已设置提醒，不会重复通知', 'info');
      } else if (res.deliveredLocally) {
        triggerSuccessHaptic();
        showToast('已设系统通知提醒（点击可直达续聊）', 'success');
      } else {
        showToast('已记录应用内提醒（可在提醒收件箱查看）', 'info');
      }
    } catch {
      showToast('设置提醒失败', 'error');
    } finally {
      setReminding(false);
    }
  };

  const handleMove = async (toStage: TaskStage) => {
    if (!task || task.stage === toStage || moveMutation.isPending) return;
    try {
      await moveMutation.mutateAsync({
        taskId: task.task_id,
        toStage,
        expectedRevision: task.revision,
      });
      triggerSuccessHaptic();
      const targetLabel = STAGES.find((s) => s.key === toStage)?.label || toStage;
      showToast(`已更新为「${targetLabel}」`, 'success');
      onClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '更新任务状态失败', 'error');
    }
  };

  const handleSaveEdit = async () => {
    if (!task) return;
    if (!titleInput.trim()) {
      triggerErrorHaptic();
      showToast('任务标题不能为空', 'warning');
      return;
    }
    if (dueInput.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(dueInput.trim())) {
      triggerErrorHaptic();
      showToast('截止日期格式应为 YYYY-MM-DD', 'warning');
      return;
    }
    try {
      await updateMutation.mutateAsync({
        taskId: task.task_id,
        expectedRevision: task.revision,
        title: titleInput.trim(),
        dueDate: dueInput.trim(),
        note: noteInput.trim(),
      });
      triggerSuccessHaptic();
      showToast('任务修改已同步', 'success');
      setEditingTaskId(null);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  const handleDelete = () => {
    if (!task) return;
    Alert.alert('删除任务', `确认删除「${task.title}」？删除后将从手机端与桌面端移除。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteMutation.mutateAsync({
                taskId: task.task_id,
                expectedRevision: task.revision,
              });
              triggerSuccessHaptic();
              showToast('已删除任务', 'success');
              onClose();
            } catch (err) {
              triggerErrorHaptic();
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const artifacts = artifactsQuery.data ?? [];
  const viewingArtifactFile = viewingArtifact ? artifactToGeneratedFile(viewingArtifact) : null;

  return (
    <Sheet
      visible={Boolean(task)}
      title={
        viewingArtifact
          ? viewingArtifact.title || '教学产物'
          : editing
            ? '编辑任务'
            : '任务详情'
      }
      onClose={() => {
        if (viewingArtifact) {
          setViewingArtifact(null);
        } else {
          onClose();
        }
      }}
      trailingLabel={
        viewingArtifact
          ? viewingArtifactFile
            ? '返回'
            : '纯文本'
          : editing
            ? updateMutation.isPending
              ? '保存中…'
              : '保存'
            : '编辑'
      }
      trailingDisabled={!viewingArtifact && updateMutation.isPending}
      onTrailingPress={() => {
        if (viewingArtifact) {
          if (viewingArtifactFile) {
            setViewingArtifact(null);
          } else {
            void Share.share({ message: artifactPreviewText(viewingArtifact) });
          }
        } else if (editing) {
          void handleSaveEdit();
        } else {
          beginEdit();
        }
      }}>
      {viewingArtifact ? (
        <View style={{ gap: spacing.md }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              setViewingArtifact(null);
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
            <SymbolIcon name="chevron.left" size={14} color={colors.accent} weight="semibold" />
            <Text style={[typography.footnote, { color: colors.accent, fontWeight: '600' }]}>
              返回任务详情
            </Text>
          </Pressable>
          {viewingArtifactFile ? (
            <View style={{ gap: spacing.md }}>
              <ChatFileCardGroup files={[viewingArtifactFile]} workspaceId={workspaceId} />
              {artifactReadableNotes(viewingArtifact) ? (
                <Card>
                  <MarkdownText content={artifactReadableNotes(viewingArtifact)} />
                </Card>
              ) : null}
            </View>
          ) : (
            <View style={{ gap: spacing.md }}>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    title={exportingPdf ? '生成 PDF…' : '导出 PDF / 发微信'}
                    icon="square.and.arrow.up"
                    loading={exportingPdf}
                    onPress={() => {
                      if (exportingPdf) return;
                      setExportingPdf(true);
                      void exportArtifactPdfAndShare({
                        title: viewingArtifact.title,
                        markdown: artifactPreviewText(viewingArtifact),
                      })
                        .then(() => triggerSuccessHaptic())
                        .catch((err) =>
                          showToast(err instanceof Error ? err.message : 'PDF 导出失败', 'error'),
                        )
                        .finally(() => setExportingPdf(false));
                    }}
                    fullWidth
                  />
                </View>
                <Button
                  title="打印"
                  icon="printer"
                  variant="secondary"
                  onPress={() => {
                    void printArtifactDocument({
                      title: viewingArtifact.title,
                      markdown: artifactPreviewText(viewingArtifact),
                    }).catch((err) =>
                      showToast(err instanceof Error ? err.message : '打印调用失败', 'error'),
                    );
                  }}
                />
              </View>
              <Card>
                <MarkdownText content={artifactPreviewText(viewingArtifact)} />
              </Card>
            </View>
          )}
        </View>
      ) : task ? (
        editing ? (
            <View style={{ gap: spacing.md }}>
              <View style={{ gap: 6 }}>
                <Text style={[typography.caption1, { color: colors.textDim }]}>任务标题</Text>
                <TextInput
                  value={titleInput}
                  onChangeText={setTitleInput}
                  placeholder="任务标题"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.body,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                />
              </View>

              <View style={{ gap: 6 }}>
                <Text style={[typography.caption1, { color: colors.textDim }]}>
                  截止日期（YYYY-MM-DD，可留空）
                </Text>
                <TextInput
                  value={dueInput}
                  onChangeText={setDueInput}
                  placeholder="2026-11-30"
                  placeholderTextColor={colors.textDim}
                  autoCapitalize="none"
                  style={[
                    typography.body,
                    styles.input,
                    {
                      color: colors.text,
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                />
              </View>

              <View style={{ gap: 6 }}>
                <Text style={[typography.caption1, { color: colors.textDim }]}>备注说明</Text>
                <TextInput
                  value={noteInput}
                  onChangeText={setNoteInput}
                  multiline
                  placeholder="补充课程重点、目标班级或执行要求"
                  placeholderTextColor={colors.textDim}
                  style={[
                    typography.body,
                    styles.multilineInput,
                    {
                      color: colors.text,
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.md,
                    },
                  ]}
                />
              </View>

              <View style={{ gap: spacing.sm, marginTop: 4 }}>
                <Button
                  title={updateMutation.isPending ? '正在保存…' : '保存修改'}
                  loading={updateMutation.isPending}
                  onPress={() => void handleSaveEdit()}
                  fullWidth
                  size="lg"
                />
                <Button
                  title="取消编辑"
                  variant="secondary"
                  onPress={() => setEditingTaskId(null)}
                  fullWidth
                />
              </View>
            </View>
          ) : (
            <View style={{ gap: spacing.lg }}>
              <Card>
                <View style={{ gap: spacing.xs }}>
                  <Pill
                    label={STAGES.find((s) => s.key === task.stage)?.label || '待开始'}
                    tone={task.stage === 'review' ? 'accent' : 'neutral'}
                    dot
                  />
                  <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                    {task.title}
                  </Text>
                  {task.note ? (
                    <Text style={[typography.body, { color: colors.textMuted }]}>{task.note}</Text>
                  ) : null}
                </View>
              </Card>

              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  切换状态
                </Text>
                <View style={styles.stageRow}>
                  {STAGES.map((stage) => {
                    const active = task.stage === stage.key;
                    return (
                      <Pressable
                        key={stage.key}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        disabled={moveMutation.isPending}
                        onPress={() => {
                          if (!active) {
                            triggerSelectionHaptic();
                            void handleMove(stage.key);
                          }
                        }}
                        style={[
                          styles.stageChip,
                          {
                            borderRadius: radii.sm,
                            backgroundColor: active ? colors.text : colors.surfaceSoft,
                            opacity: moveMutation.isPending && !active ? 0.5 : 1,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: active ? colors.canvas : colors.textMuted,
                              fontWeight: active ? '600' : '500',
                            },
                          ]}>
                          {stage.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <GroupedList variant="flat">
                <Row
                  title="截止日期"
                  value={task.due_date ? formatShortDate(task.due_date) : '未设置'}
                  icon="calendar"
                />
                <Row title="版本" value={`v${task.revision}`} icon="number" />
              </GroupedList>

              {artifacts.length > 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                    关联教学产物（{artifacts.length}）
                  </Text>
                  <GroupedList variant="flat">
                    {artifacts.map((art) => {
                      const binFile = artifactToGeneratedFile(art);
                      const visual = binFile ? getFileKindVisual(binFile.file_kind) : null;
                      return (
                        <Row
                          key={art.artifact_id}
                          title={art.title}
                          subtitle={art.relative_path || art.origin}
                          icon={(visual?.icon || 'doc.text') as never}
                          trailing={visual ? <Pill label={visual.badge} tone="accent" /> : undefined}
                          chevron
                          onPress={() => setViewingArtifact(art)}
                        />
                      );
                    })}
                  </GroupedList>
                </View>
              ) : null}

              <View style={{ gap: spacing.sm }}>
                <Button
                  title={moveMutation.isPending ? '正在同步…' : nextStageActionLabel(task.stage)}
                  onPress={() => void handleMove(nextTaskStage(task.stage))}
                  loading={moveMutation.isPending}
                  fullWidth
                  size="lg"
                />
                <View style={styles.secondaryRow}>
                  <View style={{ flex: 1 }}>
                    <Button
                      title="AI 续聊"
                      icon="sparkles"
                      variant="secondary"
                      onPress={() => {
                        onClose();
                        router.push({
                          pathname: '/chat',
                          params: { taskId: task.task_id, taskTitle: task.title },
                        } as unknown as Href);
                      }}
                      fullWidth
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      title={reminding ? '设置中…' : '提醒我'}
                      icon="bell"
                      variant="secondary"
                      loading={reminding}
                      onPress={() => void handleSetReminder()}
                      fullWidth
                    />
                  </View>
                </View>
                <Button
                  title={deleteMutation.isPending ? '正在删除…' : '删除任务'}
                  icon="trash"
                  variant="destructive"
                  loading={deleteMutation.isPending}
                  onPress={handleDelete}
                  fullWidth
                />
              </View>
            </View>
          )
        ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stageRow: {
    flexDirection: 'row',
    gap: 8,
  },
  stageChip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  multilineInput: {
    minHeight: 86,
    textAlignVertical: 'top',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
