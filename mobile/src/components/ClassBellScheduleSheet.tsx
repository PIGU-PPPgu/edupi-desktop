// M152–M154: School Bell Schedule & Class-Start Reminder Configuration Sheet
// Allows teachers to:
//   - Toggle exact class-start reminders, bell-ring recording prompt modal, & Lock Screen bell card
//   - Pick pre-class reminder lead time (0 / 3 / 5 / 10 min)
//   - Apply school bell presets or fine-tune every period's exact HH:MM bell time (e.g. 10:50)
//   - Run an instant 3-second simulated 10:50 class bell test (modal + Lock Screen card + iOS push)

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { getLiveActivityStatus } from 'edupi-duplex-audio';
import {
  applyBellPreset,
  buildUpcomingClassBellNotifications,
  CLASS_BELL_PRESETS,
  type ClassBellSettings,
  formatMinutesHHMM,
  parseHHMMToMinutes,
  updateBellPeriodTime,
} from '@/utils/classBellSchedule';
import {
  triggerManualClassBellPrompt,
  useClassBellSettings,
} from '@/state/classBellStore';
import { useDashboardData } from '@/state/queries';
import {
  ensureNotificationSetup,
  getNotificationDiagnostics,
  type NotificationPermissionState,
  sendTestClassBellNotification,
} from '@/utils/notifications';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  Sheet,
  SymbolIcon,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

const LEAD_OPTIONS: { value: 0 | 3 | 5 | 10; label: string }[] = [
  { value: 0, label: '不提前' },
  { value: 3, label: '提前 3 分' },
  { value: 5, label: '提前 5 分' },
  { value: 10, label: '提前 10 分' },
];

const PERIOD_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

interface ClassBellScheduleSheetProps {
  visible: boolean;
  onClose: () => void;
  sampleClassName?: string;
  sampleSubject?: string;
  onAfterSettingsChange?: (next: ClassBellSettings) => void;
}

export function ClassBellScheduleSheet({
  visible,
  onClose,
  sampleClassName,
  sampleSubject,
  onAfterSettingsChange,
}: ClassBellScheduleSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const { timetable } = useDashboardData();
  const { settings, updateSettings } = useClassBellSettings();

  const [editingPeriod, setEditingPeriod] = useState<number | null>(null);
  const [timeDraft, setTimeDraft] = useState('');
  const [simulatingNotif, setSimulatingNotif] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermissionState>('undetermined');
  const [liveActivityOn, setLiveActivityOn] = useState<boolean>(true);
  const [previewAnchorMs, setPreviewAnchorMs] = useState<number>(0);

  const refreshDeviceChecks = useCallback(() => {
    setPreviewAnchorMs(Date.now());
    void getNotificationDiagnostics().then((diag) => {
      setNotifPerm(diag.permissionStatus);
    });
    const la = getLiveActivityStatus();
    setLiveActivityOn(Boolean(la.ok && la.enabled !== false));
  }, []);

  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(refreshDeviceChecks, 0);
    return () => clearTimeout(t);
  }, [refreshDeviceChecks, visible]);

  const nextScheduledPreview = useMemo(() => {
    if (!settings.bellReminderEnabled || timetable.length === 0 || previewAnchorMs <= 0) {
      return null;
    }
    const planned = buildUpcomingClassBellNotifications({
      nowMs: previewAnchorMs,
      timetable,
      settings,
      horizonHours: 96,
      maxItems: 2,
    });
    if (planned.length === 0) return null;
    const first = planned[0];
    const d = new Date(first.fireAtMs + 8 * 3_600_000);
    const mm = d.getUTCMonth() + 1;
    const dd = d.getUTCDate();
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const min = String(d.getUTCMinutes()).padStart(2, '0');
    return `${mm}月${dd}日 ${hh}:${min} · ${first.title}`;
  }, [previewAnchorMs, settings, timetable]);

  const handleEnablePermissions = async () => {
    if (notifPerm === 'denied') {
      void Linking.openSettings();
      return;
    }
    const nextPerm = await ensureNotificationSetup(workspaceId, { prompt: true });
    setNotifPerm(nextPerm);
    if (nextPerm === 'granted') {
      triggerSuccessHaptic();
      showToast('系统通知已开启，准点上课提醒将自动生效', 'success');
    } else {
      void Linking.openSettings();
    }
  };

  const commit = (updater: (prev: ClassBellSettings) => ClassBellSettings) => {
    const next = updater(settings);
    updateSettings(next);
    onAfterSettingsChange?.(next);
  };

  const handleStepPeriod = (period: number, deltaMin: number) => {
    triggerLightHaptic();
    const cur = settings.periods[period]?.startMin ?? 8 * 60;
    commit((prev) => updateBellPeriodTime(prev, period, { startMin: cur + deltaMin }));
  };

  const handleOpenManualEdit = (period: number) => {
    triggerSelectionHaptic();
    const cur = settings.periods[period]?.startMin ?? 8 * 60;
    setEditingPeriod(period);
    setTimeDraft(formatMinutesHHMM(cur));
  };

  const handleSaveManualEdit = (period: number) => {
    const parsed = parseHHMMToMinutes(timeDraft);
    if (parsed === null) {
      showToast('请输入有效时间，例如 10:50', 'warning');
      return;
    }
    triggerSuccessHaptic();
    commit((prev) => updateBellPeriodTime(prev, period, { startMin: parsed }));
    setEditingPeriod(null);
  };

  const handleSimulateModalNow = () => {
    triggerSuccessHaptic();
    const period4 = settings.periods[4] ?? { startMin: 10 * 60 + 50, durationMin: 45 };
    onClose();
    setTimeout(() => {
      triggerManualClassBellPrompt({
        period: 4,
        startLabel: formatMinutesHHMM(period4.startMin),
        endLabel: formatMinutesHHMM(period4.startMin + period4.durationMin),
        className: sampleClassName || '七(2)班',
        subject: sampleSubject || '数学',
      });
    }, 280);
  };

  const handleSimulateLockScreenNotification = async () => {
    setSimulatingNotif(true);
    try {
      const period4 = settings.periods[4] ?? { startMin: 10 * 60 + 50, durationMin: 45 };
      const res = await sendTestClassBellNotification({
        workspaceId,
        className: sampleClassName || '七(2)班',
        subject: sampleSubject || '数学',
        startLabel: formatMinutesHHMM(period4.startMin),
      });
      if (res.ok) {
        triggerSuccessHaptic();
        showToast('3 秒后送达上课铃声通知！现在可以锁屏测试下拉一键录课。', 'success');
      } else {
        showToast(res.error || '请先在 iOS 设置中允许 EduPi 通知', 'warning');
      }
    } finally {
      setSimulatingNotif(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="作息铃声与准点上课提醒"
      subtitle="按学校真实铃声精确提醒上课、弹框询问课堂记录并同步锁屏组件">
      <View style={{ gap: spacing.sm + 4, paddingBottom: spacing.md }}>
        {/* M155: Real-Device Permission & Next Bell Live Self-Check */}
        <Card variant="soft" padding="md" style={{ gap: 8 }}>
          <View style={styles.switchRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <SymbolIcon name="checkmark.shield.fill" size={15} color={colors.accent} />
              <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                真机响铃状态自检
              </Text>
            </View>
            <Pill
              label={
                notifPerm === 'granted' && liveActivityOn && timetable.length > 0
                  ? '全部就绪'
                  : '有待开启项'
              }
              tone={
                notifPerm === 'granted' && liveActivityOn && timetable.length > 0
                  ? 'success'
                  : 'warning'
              }
            />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Pill
              label={notifPerm === 'granted' ? '通知权限：已开' : '通知权限：未开'}
              tone={notifPerm === 'granted' ? 'success' : 'danger'}
            />
            <Pill
              label={liveActivityOn ? '锁屏实时活动：已开' : '锁屏实时活动：未开'}
              tone={liveActivityOn ? 'success' : 'warning'}
            />
            <Pill
              label={timetable.length > 0 ? `已导入 ${timetable.length} 节课` : '周课表为空'}
              tone={timetable.length > 0 ? 'neutral' : 'warning'}
            />
          </View>
          {nextScheduledPreview ? (
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              下一次提醒：{nextScheduledPreview}
            </Text>
          ) : timetable.length === 0 ? (
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              你的周课表暂为空，请先在「周课表」导入或添加课节，准点上课提醒才会按课表触发。
            </Text>
          ) : null}
          {notifPerm !== 'granted' || !liveActivityOn ? (
            <Button
              title={notifPerm !== 'granted' ? '一键开启系统通知权限' : '去系统设置开启「实时活动」'}
              variant="secondary"
              size="sm"
              icon="gearshape.fill"
              fullWidth
              onPress={() => void handleEnablePermissions()}
            />
          ) : null}
        </Card>

        {/* Master switches */}
        <Card variant="surface" padding="md" style={{ gap: 12 }}>
          <View style={styles.switchRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                准点上课提醒
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                仅按你的真实课表与临时调停课提醒，周末无课不打扰
              </Text>
            </View>
            <Switch
              value={settings.bellReminderEnabled}
              onValueChange={(val) => {
                triggerSelectionHaptic();
                commit((prev) => ({ ...prev, bellReminderEnabled: val }));
              }}
              trackColor={{ false: colors.surfaceSoft, true: colors.accent }}
            />
          </View>

          <View style={[styles.divider, { backgroundColor: colors.separator }]} />

          <View style={styles.switchRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                铃响瞬间询问「是否记录课堂」
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                到点自动弹出简洁确认框，锁屏通知长按也可直接开录
              </Text>
            </View>
            <Switch
              value={settings.bellRecordPromptEnabled}
              onValueChange={(val) => {
                triggerSelectionHaptic();
                commit((prev) => ({ ...prev, bellRecordPromptEnabled: val }));
              }}
              trackColor={{ false: colors.surfaceSoft, true: colors.accent }}
            />
          </View>

          <View style={[styles.divider, { backgroundColor: colors.separator }]} />

          <View style={styles.switchRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                同步推送锁屏演示/录课大卡片
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                上课时亮在 iPhone 锁屏与灵动岛，锁屏状态下也能随时操作
              </Text>
            </View>
            <Switch
              value={settings.lockScreenBellCardEnabled}
              onValueChange={(val) => {
                triggerSelectionHaptic();
                commit((prev) => ({ ...prev, lockScreenBellCardEnabled: val }));
              }}
              trackColor={{ false: colors.surfaceSoft, true: colors.accent }}
            />
          </View>

          {/* Pre-class lead time pills */}
          <View style={{ gap: 6, paddingTop: 4 }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              课前提醒提前量
            </Text>
            <View style={styles.chipRow}>
              {LEAD_OPTIONS.map((opt) => {
                const active = settings.preClassLeadMinutes === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => {
                      triggerSelectionHaptic();
                      commit((prev) => ({ ...prev, preClassLeadMinutes: opt.value }));
                    }}
                    style={[
                      styles.chip,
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
                          color: active ? colors.accentContrast : colors.text,
                          fontWeight: '600',
                        },
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Card>

        {/* Quick School Bell Presets */}
        <View style={{ gap: 6 }}>
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
            一键套用学校作息模板
          </Text>
          <View style={{ gap: 6 }}>
            {CLASS_BELL_PRESETS.map((preset) => {
              const active = settings.presetId === preset.id;
              return (
                <Pressable
                  key={preset.id}
                  onPress={() => {
                    triggerSuccessHaptic();
                    commit((prev) => applyBellPreset(prev, preset.id));
                    showToast(`已切换为「${preset.label}」`, 'success');
                  }}
                  style={[
                    styles.presetRow,
                    {
                      borderRadius: radii.md,
                      backgroundColor: active ? colors.accentSoft : colors.surface,
                      borderColor: active ? colors.accent : colors.border,
                    },
                  ]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      style={[
                        typography.footnote,
                        {
                          color: active ? colors.accent : colors.text,
                          fontWeight: '600',
                        },
                      ]}>
                      {preset.label}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      {preset.subtitle}
                    </Text>
                  </View>
                  {active ? <Pill label="当前" tone="accent" /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Per-period exact HH:MM editor */}
        <Card variant="surface" padding="md" style={{ gap: 8 }}>
          <View style={styles.switchRow}>
            <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
              各节精确上课铃声（点时间可直接改，如 10:50）
            </Text>
          </View>

          {PERIOD_NUMBERS.map((period) => {
            const cfg = settings.periods[period];
            if (!cfg) return null;
            const startStr = formatMinutesHHMM(cfg.startMin);
            const endStr = formatMinutesHHMM(cfg.startMin + cfg.durationMin);
            const isEditing = editingPeriod === period;

            return (
              <View
                key={period}
                style={[styles.periodRow, { borderBottomColor: colors.separator }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                    第 {period} 节
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>
                    {startStr} – {endStr}（{cfg.durationMin}分）
                  </Text>
                </View>

                {isEditing ? (
                  <View style={styles.inlineEditRow}>
                    <TextInput
                      value={timeDraft}
                      onChangeText={setTimeDraft}
                      placeholder="10:50"
                      placeholderTextColor={colors.textDim}
                      keyboardType="numbers-and-punctuation"
                      style={[
                        styles.timeInput,
                        {
                          color: colors.text,
                          borderColor: colors.accent,
                          backgroundColor: colors.surfaceSoft,
                          borderRadius: radii.sm,
                        },
                      ]}
                      maxLength={5}
                      autoFocus
                    />
                    <Button
                      title="确定"
                      size="sm"
                      variant="accent"
                      onPress={() => handleSaveManualEdit(period)}
                    />
                  </View>
                ) : (
                  <View style={styles.stepperRow}>
                    <Pressable
                      onPress={() => handleStepPeriod(period, -5)}
                      style={[
                        styles.stepBtn,
                        { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
                      ]}>
                      <Text style={[typography.caption2, { color: colors.text }]}>-5</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => handleOpenManualEdit(period)}
                      style={[
                        styles.timeBadge,
                        {
                          backgroundColor: colors.accentSoft,
                          borderColor: colors.accentBorder,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.footnote,
                          {
                            color: colors.accent,
                            fontWeight: '700',
                            fontVariant: ['tabular-nums'],
                          },
                        ]}>
                        {startStr}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => handleStepPeriod(period, 5)}
                      style={[
                        styles.stepBtn,
                        { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
                      ]}>
                      <Text style={[typography.caption2, { color: colors.text }]}>+5</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </Card>

        {/* Instant 3-Second Bell & Lock Screen Test */}
        <Card variant="soft" padding="md" style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <SymbolIcon name="bell.badge.fill" size={16} color={colors.accent} />
            <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
              立即试演上课铃声与锁屏记录组件
            </Text>
          </View>
          <Text style={[typography.caption1, { color: colors.textMuted }]}>
            不用等到下节课，点下方即可当场验证 App 内弹框、锁屏 Live Activity 大卡片与 3 秒后的锁屏交互通知。
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button
                title="立即弹框+锁屏卡"
                variant="accent"
                size="sm"
                icon="waveform"
                fullWidth
                onPress={handleSimulateModalNow}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title="3秒后发锁屏通知"
                variant="secondary"
                size="sm"
                icon="bell.fill"
                fullWidth
                loading={simulatingNotif}
                onPress={() => void handleSimulateLockScreenNotification()}
              />
            </View>
          </View>
        </Card>

        {/* Lock Screen Widget quick guide */}
        <Card variant="surface" padding="md" style={{ gap: 4 }}>
          <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
            如何把「课堂记录」与「讲台演示」放到 iPhone 锁屏？
          </Text>
          <Text style={[typography.caption1, { color: colors.textMuted }]}>
            长按 iPhone 锁屏壁纸 → 点「自定义」→ 点「锁定屏幕」→ 在时间下方添加 EduPi 的「锁屏课堂记录」与「锁屏讲台演示」组件，锁屏抬手即可一键开录或进讲台。
          </Text>
        </Card>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  periodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepBtn: {
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  timeBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 64,
    alignItems: 'center',
  },
  inlineEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timeInput: {
    width: 74,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderWidth: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '600',
  },
});
