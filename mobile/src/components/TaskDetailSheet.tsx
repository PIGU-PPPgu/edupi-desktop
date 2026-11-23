import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { type MobileTask, type TaskStage } from '@/api';
import { useMoveTaskStageMutation } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  GroupedList,
  Pill,
  Row,
  Sheet,
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { formatShortDate } from '@/utils/date';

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

interface TaskDetailSheetProps {
  task: MobileTask | null;
  onClose: () => void;
}

export function TaskDetailSheet({ task, onClose }: TaskDetailSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const moveMutation = useMoveTaskStageMutation();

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

  return (
    <Sheet visible={Boolean(task)} title="任务详情" onClose={onClose}>
      {task ? (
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

          <Button
            title={moveMutation.isPending ? '正在同步…' : nextStageActionLabel(task.stage)}
            onPress={() => void handleMove(nextTaskStage(task.stage))}
            loading={moveMutation.isPending}
            fullWidth
            size="lg"
          />
        </View>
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
});
