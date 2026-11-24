import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  useWslhAddStudentMutation,
  useWslhDeleteStudentMutation,
  useWslhUpdateStudentMutation,
} from '@/api/wslh/queries';
import type { WslhStudent } from '@/api/wslh/types';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Sheet,
  TactilePushButton,
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface WslhStudentManageSheetProps {
  visible: boolean;
  onClose: () => void;
  editingStudent?: WslhStudent | null;
  suggestedNextNo?: number;
  onDeleted?: () => void;
}

export function WslhStudentManageSheet({
  visible,
  onClose,
  editingStudent = null,
  suggestedNextNo = 1,
  onDeleted,
}: WslhStudentManageSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassName } = useWslhSession();

  const addMutation = useWslhAddStudentMutation();
  const updateMutation = useWslhUpdateStudentMutation();
  const deleteMutation = useWslhDeleteStudentMutation();

  const [name, setName] = useState('');
  const [noText, setNoText] = useState('');
  const [seatNoText, setSeatNoText] = useState('');
  const [gender, setGender] = useState<'男' | '女' | ''>('');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [tagsText, setTagsText] = useState('');

  const isEditing = Boolean(editingStudent);
  const syncKey = visible
    ? `${editingStudent?._id || editingStudent?.id || 'new'}:${suggestedNextNo}`
    : 'closed';
  const [appliedSyncKey, setAppliedSyncKey] = useState<string>('closed');

  if (syncKey !== appliedSyncKey) {
    setAppliedSyncKey(syncKey);
    if (visible) {
      if (editingStudent) {
        setName(editingStudent.name || '');
        setNoText(
          typeof editingStudent.no === 'number' && editingStudent.no > 0
            ? String(editingStudent.no)
            : '',
        );
        setSeatNoText(
          typeof editingStudent.seatNo === 'number' && editingStudent.seatNo > 0
            ? String(editingStudent.seatNo)
            : '',
        );
        setGender(
          editingStudent.gender === '男' || editingStudent.gender === '女'
            ? editingStudent.gender
            : '',
        );
        setParentName(editingStudent.parentName || '');
        setParentPhone('');
        setTagsText(Array.isArray(editingStudent.tags) ? editingStudent.tags.join('，') : '');
      } else {
        setName('');
        setNoText(String(Math.max(1, suggestedNextNo)));
        setSeatNoText('');
        setGender('');
        setParentName('');
        setParentPhone('');
        setTagsText('');
      }
    }
  }

  const saving = addMutation.isPending || updateMutation.isPending;

  const handleSave = async () => {
    const trimmedName = name.trim();
    const parsedNo = Number.parseInt(noText.trim(), 10);
    const parsedSeat = seatNoText.trim() ? Number.parseInt(seatNoText.trim(), 10) : undefined;
    if (!trimmedName) {
      triggerErrorHaptic();
      showToast('请输入学生姓名', 'warning');
      return;
    }
    if (!Number.isInteger(parsedNo) || parsedNo <= 0) {
      triggerErrorHaptic();
      showToast('学号必须为正整数（如 1、2、3）', 'warning');
      return;
    }
    if (parsedSeat !== undefined && (!Number.isInteger(parsedSeat) || parsedSeat <= 0)) {
      triggerErrorHaptic();
      showToast('座号需为正整数或留空', 'warning');
      return;
    }
    const tags = tagsText
      .split(/[,，、;\n]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      if (editingStudent) {
        const sid = editingStudent._id || editingStudent.id || '';
        if (!sid) return;
        await updateMutation.mutateAsync({
          studentId: sid,
          name: trimmedName,
          no: parsedNo,
          ...(parsedSeat !== undefined ? { seatNo: parsedSeat } : {}),
          ...(gender ? { gender } : {}),
          ...(parentName.trim() ? { parentName: parentName.trim() } : {}),
          ...(parentPhone.trim() ? { parentPhone: parentPhone.trim() } : {}),
          tags,
        });
        triggerSuccessHaptic();
        showToast(`已更新「${trimmedName}」并同步至万事留痕`, 'success');
      } else {
        await addMutation.mutateAsync({
          name: trimmedName,
          no: parsedNo,
          ...(parsedSeat !== undefined ? { seatNo: parsedSeat } : {}),
          ...(gender ? { gender } : {}),
          ...(parentName.trim() ? { parentName: parentName.trim() } : {}),
          ...(parentPhone.trim() ? { parentPhone: parentPhone.trim() } : {}),
          tags,
        });
        triggerSuccessHaptic();
        showToast(`已新增学生「${trimmedName}」至${activeClassName || '当前班级'}`, 'success');
      }
      onClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存学生资料失败', 'error');
    }
  };

  const handleDelete = () => {
    if (!editingStudent) return;
    const sid = editingStudent._id || editingStudent.id || '';
    if (!sid) return;
    Alert.alert(
      '移除班务学生',
      `确认将「${editingStudent.name}」从${activeClassName || '当前班级'}名册中移除？如已绑定学校学籍，系统将按学籍异动规则拦截。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '确认移除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await deleteMutation.mutateAsync(sid);
                triggerSuccessHaptic();
                showToast(`已移除「${editingStudent.name}」`, 'success');
                onClose();
                onDeleted?.();
              } catch (err) {
                triggerErrorHaptic();
                showToast(err instanceof Error ? err.message : '移除学生失败', 'error');
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <Sheet
      visible={visible}
      title={isEditing ? '编辑班务名册' : `新增学生${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={onClose}
      trailingLabel={saving ? '保存中…' : '保存'}
      trailingDisabled={saving}
      onTrailingPress={() => void handleSave()}>
      <View style={{ gap: spacing.md }}>
        <View style={{ gap: 6 }}>
          <Text style={[typography.caption1, { color: colors.textDim }]}>学生姓名 *</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="例如：张小明"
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
        </View>

        <View style={styles.row2}>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>班内学号 *</Text>
            <TextInput
              value={noText}
              onChangeText={setNoText}
              keyboardType="number-pad"
              placeholder="如 1"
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
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>座号（可选）</Text>
            <TextInput
              value={seatNoText}
              onChangeText={setSeatNoText}
              keyboardType="number-pad"
              placeholder="留空不设"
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
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <Text style={[typography.caption1, { color: colors.textDim }]}>性别（可选）</Text>
          <View style={styles.row2}>
            {(['男', '女', ''] as const).map((g) => {
              const active = gender === g;
              return (
                <Pressable
                  key={g || 'unset'}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setGender(g);
                  }}
                  style={[
                    styles.genderChip,
                    {
                      borderRadius: radii.sm,
                      backgroundColor: active ? colors.text : colors.surfaceSoft,
                      borderColor: active ? colors.text : colors.border,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.footnote,
                      { color: active ? colors.canvas : colors.textMuted, fontWeight: '600' },
                    ]}>
                    {g || '未填'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.row2}>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>第一监护人（可选）</Text>
            <TextInput
              value={parentName}
              onChangeText={setParentName}
              placeholder="例如：张妈妈"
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
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim }]}>
              {isEditing ? '更换手机号（留空不变）' : '监护人手机号'}
            </Text>
            <TextInput
              value={parentPhone}
              onChangeText={setParentPhone}
              keyboardType="phone-pad"
              placeholder="11 位手机号"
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
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <Text style={[typography.caption1, { color: colors.textDim }]}>
            特征标签（逗号或顿号分隔）
          </Text>
          <TextInput
            value={tagsText}
            onChangeText={setTagsText}
            placeholder="例如：班长，数学课代表，走读"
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
        </View>

        <TactilePushButton
          title={saving ? '正在同步至万事留痕…' : isEditing ? '保存名册修改' : '新增至班级名册'}
          icon="checkmark"
          loading={saving}
          disabled={saving || !name.trim() || !noText.trim()}
          onPress={() => void handleSave()}
        />

        {isEditing ? (
          <Button
            title={deleteMutation.isPending ? '正在移除…' : '从本班名册移除'}
            icon="trash"
            variant="destructive"
            loading={deleteMutation.isPending}
            onPress={handleDelete}
            fullWidth
          />
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  row2: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  genderChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
