import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useCreateTaskMutation } from '@/state/queries';
import { useTheme } from '@/theme';
import { Button, Sheet, triggerErrorHaptic, triggerSelectionHaptic, triggerSuccessHaptic, useToast } from '@/ui';
import { getTodayIso } from '@/utils/date';

interface TaskFormSheetProps {
  visible: boolean;
  onClose: () => void;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function TaskFormSheet({ visible, onClose }: TaskFormSheetProps) {
  return (
    <Sheet visible={visible} title="新建任务" onClose={onClose}>
      {visible ? <TaskFormBody onClose={onClose} /> : null}
    </Sheet>
  );
}

function TaskFormBody({ onClose }: { onClose: () => void }) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const createMutation = useCreateTaskMutation();

  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');

  const today = getTodayIso();
  const tomorrow = addDaysIso(1);
  const inThreeDays = addDaysIso(3);

  const quickDates = [
    { label: '今天', value: today },
    { label: '明天', value: tomorrow },
    { label: '三天后', value: inThreeDays },
    { label: '不设日期', value: '' },
  ];

  const canSubmit = title.trim().length > 0 && !createMutation.isPending;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    if (dueDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate.trim())) {
      triggerErrorHaptic();
      showToast('截止日期格式请使用 YYYY-MM-DD', 'warning');
      return;
    }
    try {
      await createMutation.mutateAsync({
        title: title.trim(),
        dueDate: dueDate.trim() || null,
        note: note.trim() || null,
      });
      triggerSuccessHaptic();
      showToast('已创建任务并同步到云端', 'success');
      onClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '创建任务失败', 'error');
    }
  };

  return (
      <View style={{ gap: spacing.lg }}>
        <View style={{ gap: spacing.xs }}>
          <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
            任务标题
          </Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="例如：批改测试一班函数练习"
            placeholderTextColor={colors.textDim}
            autoFocus
            returnKeyType="done"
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
        </View>

        <View style={{ gap: spacing.xs }}>
          <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
            截止日期
          </Text>
          <View style={styles.chipRow}>
            {quickDates.map((item) => {
              const active = dueDate === item.value;
              return (
                <Pressable
                  key={item.label}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setDueDate(item.value);
                  }}
                  style={[
                    styles.chip,
                    {
                      borderRadius: radii.sm,
                      backgroundColor: active ? colors.text : colors.surfaceSoft,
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
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            value={dueDate}
            onChangeText={setDueDate}
            placeholder="YYYY-MM-DD（可选）"
            placeholderTextColor={colors.textDim}
            keyboardType="numbers-and-punctuation"
            style={[
              typography.subheadline,
              styles.input,
              {
                color: colors.text,
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]}
          />
        </View>

        <View style={{ gap: spacing.xs }}>
          <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
            备注
          </Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="补充要点、涉及班级或提醒事项…"
            placeholderTextColor={colors.textDim}
            multiline
            textAlignVertical="top"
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
          title={createMutation.isPending ? '正在保存…' : '创建任务'}
          onPress={() => void handleSubmit()}
          loading={createMutation.isPending}
          disabled={!canSubmit}
          fullWidth
          size="lg"
        />
      </View>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textArea: {
    minHeight: 92,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
});
