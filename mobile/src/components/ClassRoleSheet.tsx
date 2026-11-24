import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  CLASS_ROLE_OPTIONS,
  COMMON_SUBJECT_PRESETS,
  type ClassRoleConfig,
  getClassRoleMeta,
  type TeacherClassRole,
} from '@/state/classRole';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  SectionHeader,
  Sheet,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface ClassRoleSheetProps {
  visible: boolean;
  className?: string;
  currentConfig: ClassRoleConfig;
  isManualOverride: boolean;
  onSave: (next: { role: TeacherClassRole; subjectLabel?: string }) => Promise<void> | void;
  onResetAuto?: () => Promise<void> | void;
  onClose: () => void;
}

export function ClassRoleSheet({
  visible,
  className,
  currentConfig,
  isManualOverride,
  onSave,
  onResetAuto,
  onClose,
}: ClassRoleSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [role, setRole] = useState<TeacherClassRole>(currentConfig.role);
  const [subject, setSubject] = useState(currentConfig.subjectLabel || '');

  const meta = getClassRoleMeta(role);

  const handleSave = async () => {
    await onSave({
      role,
      subjectLabel: meta.supportsSubject ? subject.trim() || undefined : undefined,
    });
    triggerSuccessHaptic();
    showToast(`已切换为「${meta.label}${meta.supportsSubject && subject.trim() ? ` · ${subject.trim()}` : ''}」`, 'success');
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      title={`班级身份标签${className ? ` · ${className}` : ''}`}
      onClose={onClose}
      trailingLabel={isManualOverride && onResetAuto ? '恢复自动' : undefined}
      onTrailingPress={
        isManualOverride && onResetAuto
          ? () => {
              void Promise.resolve(onResetAuto()).then(() => {
                triggerLightHaptic();
                showToast('已恢复按课表与班务权限自动推断', 'info');
                onClose();
              });
            }
          : undefined
      }>
      <View style={{ gap: spacing.lg }}>
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="你在这个班的身份" />
          <View style={{ gap: spacing.xs }}>
            {CLASS_ROLE_OPTIONS.map((opt) => {
              const selected = role === opt.role;
              return (
                <Pressable
                  key={opt.role}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    triggerSelectionHaptic();
                    setRole(opt.role);
                  }}>
                  <Card
                    variant={selected ? 'tinted' : 'surface'}
                    accentStripeColor={selected ? colors.accent : undefined}
                    padding="md">
                    <View style={styles.optionRow}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <View style={styles.optionHead}>
                          <Text style={[typography.headline, { color: colors.text }]}>
                            {opt.label}
                          </Text>
                          {selected ? <Pill label="当前" tone="accent" dot /> : null}
                        </View>
                        <Text style={[typography.caption1, { color: colors.textMuted }]}>
                          {opt.subtitle}
                        </Text>
                      </View>
                      <SymbolIcon
                        name={selected ? 'checkmark.circle.fill' : 'circle'}
                        size={18}
                        color={selected ? colors.accent : colors.textDim}
                      />
                    </View>
                  </Card>
                </Pressable>
              );
            })}
          </View>
        </View>

        {meta.supportsSubject ? (
          <View style={{ gap: spacing.xs }}>
            <SectionHeader title="任教学科（用于备课与作业筛选）" />
            <TextInput
              value={subject}
              onChangeText={setSubject}
              placeholder="例如：数学、语文、英语"
              placeholderTextColor={colors.textDim}
              style={[
                styles.input,
                typography.body,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
            <View style={styles.subjectWrap}>
              {COMMON_SUBJECT_PRESETS.map((preset) => {
                const active = subject.trim() === preset;
                return (
                  <Pressable
                    key={preset}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setSubject(active ? '' : preset);
                    }}
                    style={[
                      styles.subjectChip,
                      {
                        borderRadius: radii.pill,
                        backgroundColor: active ? colors.accent : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.border,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        {
                          color: active ? colors.canvas : colors.textMuted,
                          fontWeight: active ? '600' : '400',
                        },
                      ]}>
                      {preset}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <Button
          title="应用此班级身份"
          variant="accent"
          fullWidth
          onPress={() => void handleSave()}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  optionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  subjectWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  subjectChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
