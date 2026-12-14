// M101 (#9): This-Week Temporary Schedule Override Sheet (Auto-Resets Next Monday)
// Supports one-sentence natural language overrides or structured swap/substitute/exam/cancel rules,
// without EVER mutating the permanent weekly timetable in `edupi.education_inputs`.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  fetchTempScheduleOverrides,
  mutateTempScheduleOverrideApi,
  type TempScheduleOverrideKind,
} from '@/api/l4AndSpace';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  Sheet,
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

const WEEKDAYS = [
  { day: 1, label: '周一' },
  { day: 2, label: '周二' },
  { day: 3, label: '周三' },
  { day: 4, label: '周四' },
  { day: 5, label: '周五' },
  { day: 6, label: '周六' },
  { day: 7, label: '周日' },
];

const OVERRIDE_KINDS: { value: TempScheduleOverrideKind; label: string }[] = [
  { value: 'swap', label: '两节对调' },
  { value: 'substitute', label: '临时代课' },
  { value: 'exam', label: '考试停课' },
  { value: 'cancel', label: '临时停课' },
];

export interface TempScheduleOverrideSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function TempScheduleOverrideSheet({ visible, onClose }: TempScheduleOverrideSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [quickText, setQuickText] = useState('');
  const [kind, setKind] = useState<TempScheduleOverrideKind>('swap');
  const [dayOfWeek, setDayOfWeek] = useState(3);
  const [periodStr, setPeriodStr] = useState('2');
  const [targetDay, setTargetDay] = useState(5);
  const [targetPeriodStr, setTargetPeriodStr] = useState('4');
  const [subSubject, setSubSubject] = useState('');
  const [subClass, setSubClass] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const overridesQuery = useQuery({
    queryKey: ['temp-schedule-overrides', workspaceId],
    queryFn: () => fetchTempScheduleOverrides(workspaceId!),
    enabled: Boolean(visible && workspaceId),
    staleTime: 10_000,
  });

  const invalidateAfterChange = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['temp-schedule-overrides', workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ['class-trends-preclass', workspaceId] }),
    ]);
  };

  const handleQuickParseAdd = async () => {
    const clean = quickText.trim();
    if (!workspaceId || !clean || busy) return;
    setBusy(true);
    try {
      const res = await mutateTempScheduleOverrideApi(workspaceId, {
        op: 'parse_and_add',
        text: clean,
      });
      await invalidateAfterChange();
      setQuickText('');
      triggerSuccessHaptic();
      showToast(
        res.added_description ? `本周已生效：${res.added_description}` : '已添加本周临时调课',
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '解析临时调课失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleManualAdd = async () => {
    if (!workspaceId || busy) return;
    const p1 = Number.parseInt(periodStr, 10);
    const p2 = Number.parseInt(targetPeriodStr, 10);
    if (!Number.isInteger(p1) || p1 < 1 || p1 > 12) {
      showToast('请填写有效节次（1-12）', 'warning');
      return;
    }
    if (kind === 'swap' && (!Number.isInteger(p2) || p2 < 1 || p2 > 12)) {
      showToast('请填写目标有效节次（1-12）', 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await mutateTempScheduleOverrideApi(workspaceId, {
        op: 'add',
        kind,
        dayOfWeek,
        period: p1,
        ...(kind === 'swap' ? { targetDayOfWeek: targetDay, targetPeriod: p2 } : {}),
        ...(kind === 'substitute'
          ? { subject: subSubject.trim() || '代课', className: subClass.trim() || undefined }
          : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      await invalidateAfterChange();
      setSubSubject('');
      setSubClass('');
      setNote('');
      triggerSuccessHaptic();
      showToast(
        res.added_description ? `本周已生效：${res.added_description}` : '已添加本周临时调课',
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存本周临时调课失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (overrideId: string) => {
    if (!workspaceId || busy) return;
    setBusy(true);
    try {
      await mutateTempScheduleOverrideApi(workspaceId, {
        op: 'remove',
        overrideId,
      });
      await invalidateAfterChange();
      triggerSelectionHaptic();
      showToast('已撤销该项临时改动，恢复原课节', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '撤销失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleClearWeek = async () => {
    if (!workspaceId || busy) return;
    setBusy(true);
    try {
      await mutateTempScheduleOverrideApi(workspaceId, { op: 'clear_week' });
      await invalidateAfterChange();
      triggerSelectionHaptic();
      showToast('已清空本周全部临时改动，恢复原周课表', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '清空失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const activeOverrides = overridesQuery.data?.active_overrides ?? [];
  const weekStart = overridesQuery.data?.week_start;
  const nextResetDate = overridesQuery.data?.next_reset_date;

  return (
    <Sheet visible={visible} title="本周临时调课与代课覆写" onClose={onClose}>
      <View style={{ gap: spacing.md }}>
        <Card variant="soft" padding="sm">
          <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
            仅对本周生效，绝不改动永久周课表
          </Text>
          <Text style={[typography.caption2, { color: colors.textMuted, marginTop: 2, lineHeight: 17 }]}>
            {weekStart && nextResetDate
              ? `当前生效周：${weekStart} 起；下周一（${nextResetDate}）自动恢复原课表，首页「课前 60 秒卡」与语音通话会同步按本周改动提醒。`
              : '临时调课、帮代课、期中考试停课均仅作用于本周，下周一自动恢复原课表。'}
          </Text>
        </Card>

        {/* Natural-language one-sentence input */}
        <View style={{ gap: 8 }}>
          <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
            一句话录入本周临时改动
          </Text>
          <TextInput
            value={quickText}
            onChangeText={setQuickText}
            placeholder="例：周三第2节和周五第4节对调 / 明天第3节帮代702班数学 / 周四第1节期中考试停课"
            placeholderTextColor={colors.textDim}
            multiline
            style={[
              typography.footnote,
              styles.inputArea,
              {
                color: colors.text,
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]}
          />
          <Button
            title={busy ? '处理中…' : '一句话解析并仅本周生效'}
            icon="sparkles"
            size="sm"
            loading={busy}
            disabled={!quickText.trim() || busy}
            onPress={() => void handleQuickParseAdd()}
            fullWidth
          />
        </View>

        {/* Active overrides list */}
        <View style={{ gap: 8 }}>
          <View style={styles.sectionRow}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700', flex: 1 }]}>
              本周已生效的临时改动（{activeOverrides.length}）
            </Text>
            {activeOverrides.length > 0 ? (
              <Pressable onPress={() => void handleClearWeek()} hitSlop={8}>
                <Text style={[typography.caption2, { color: colors.danger, fontWeight: '600' }]}>
                  全部复原
                </Text>
              </Pressable>
            ) : null}
          </View>
          {activeOverrides.length === 0 ? (
            <Card variant="soft" padding="sm">
              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                本周暂无临时调课或停课改动，按原周课表正常运行。
              </Text>
            </Card>
          ) : (
            activeOverrides.map((item) => (
              <Card key={item.override_id} variant="elevated" padding="sm">
                <View style={styles.overrideRow}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={styles.badgeRow}>
                      <Pill
                        label={
                          item.kind === 'swap'
                            ? '本周对调'
                            : item.kind === 'substitute'
                              ? '临时代课'
                              : item.kind === 'exam'
                                ? '考试停课'
                                : '临时停课'
                        }
                        tone={item.kind === 'exam' || item.kind === 'cancel' ? 'warning' : 'accent'}
                      />
                    </View>
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                      {item.description || `周${item.day_of_week}第${item.period}节`}
                    </Text>
                  </View>
                  <Button
                    title="撤销"
                    size="sm"
                    variant="plain"
                    disabled={busy}
                    onPress={() => void handleRemove(item.override_id)}
                  />
                </View>
              </Card>
            ))
          )}
        </View>

        {/* Manual structured editor */}
        <View style={{ gap: 8 }}>
          <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
            手动指定调课 / 代课 / 停课
          </Text>
          <View style={styles.chipRow}>
            {OVERRIDE_KINDS.map((opt) => {
              const active = kind === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => {
                    triggerSelectionHaptic();
                    setKind(opt.value);
                  }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                      borderColor: active ? colors.accent : colors.border,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      { color: active ? colors.accent : colors.textMuted, fontWeight: '600' },
                    ]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.weekdayRow}>
            {WEEKDAYS.map((w) => {
              const active = dayOfWeek === w.day;
              return (
                <Pressable
                  key={`src-${w.day}`}
                  onPress={() => setDayOfWeek(w.day)}
                  style={[
                    styles.dayChip,
                    {
                      backgroundColor: active ? colors.accent : colors.surfaceSoft,
                      borderRadius: radii.sm,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      { color: active ? '#FFFFFF' : colors.textMuted, fontWeight: '600' },
                    ]}>
                    {w.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.twoCol}>
            <TextInput
              value={periodStr}
              onChangeText={setPeriodStr}
              keyboardType="number-pad"
              placeholder="第几节 (1-12)"
              placeholderTextColor={colors.textDim}
              style={[
                typography.footnote,
                styles.smallInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
            {kind === 'swap' ? (
              <TextInput
                value={targetPeriodStr}
                onChangeText={setTargetPeriodStr}
                keyboardType="number-pad"
                placeholder="对调目标节次"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.footnote,
                  styles.smallInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            ) : kind === 'substitute' ? (
              <TextInput
                value={subClass}
                onChangeText={setSubClass}
                placeholder="代课班级（如 702班）"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.footnote,
                  styles.smallInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            ) : (
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="原因备注（如 期中数学考试）"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.footnote,
                  styles.smallInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            )}
          </View>

          {kind === 'swap' ? (
            <View style={{ gap: 4 }}>
              <Text style={[typography.caption2, { color: colors.textDim }]}>对调目标星期</Text>
              <View style={styles.weekdayRow}>
                {WEEKDAYS.map((w) => {
                  const active = targetDay === w.day;
                  return (
                    <Pressable
                      key={`dst-${w.day}`}
                      onPress={() => setTargetDay(w.day)}
                      style={[
                        styles.dayChip,
                        {
                          backgroundColor: active ? colors.accent : colors.surfaceSoft,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption2,
                          { color: active ? '#FFFFFF' : colors.textMuted, fontWeight: '600' },
                        ]}>
                        {w.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : kind === 'substitute' ? (
            <View style={styles.twoCol}>
              <TextInput
                value={subSubject}
                onChangeText={setSubSubject}
                placeholder="学科（如 数学）"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.footnote,
                  styles.smallInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="备注（如 帮王老师代课）"
                placeholderTextColor={colors.textDim}
                style={[
                  typography.footnote,
                  styles.smallInput,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>
          ) : null}

          <Button
            title="添加到本周临时覆写"
            icon="calendar.badge.clock"
            variant="secondary"
            size="sm"
            disabled={busy}
            onPress={() => void handleManualAdd()}
            fullWidth
          />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  inputArea: {
    minHeight: 68,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    textAlignVertical: 'top',
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  overrideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  weekdayRow: {
    flexDirection: 'row',
    gap: 4,
  },
  dayChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 8,
  },
  smallInput: {
    flex: 1,
    minHeight: 38,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
