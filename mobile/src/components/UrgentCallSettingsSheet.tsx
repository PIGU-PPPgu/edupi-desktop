// Urgent Incoming Call Management & Live Test Sheet (M36 · Scheme 2)
// Lets teachers:
// 1. Test instant WeChat/FaceTime-style incoming call -> answer -> live voice briefing right now.
// 2. Test 5-second Lock Screen Time-Sensitive incoming call (tap, lock iPhone, hear edupi-ringtone.wav).
// 3. Schedule a custom urgent call or view/cancel upcoming & recent urgent calls.

import {
  startOrUpdateAiLiveActivity,
} from 'edupi-duplex-audio';
import * as Notifications from 'expo-notifications';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  fetchUrgentCalls,
  respondUrgentCall,
  triggerUrgentCall,
  type UrgentCallRecord,
  type UrgentCallsPayload,
} from '@/api';
import { emitLocalUrgentCall } from '@/components/UrgentIncomingCallHost';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  GroupedList,
  Pill,
  Row,
  SectionHeader,
  Sheet,
  SymbolIcon,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import {
  ensureNotificationSetup,
  getNotificationDiagnostics,
  URGENT_CALL_CATEGORY_ID,
} from '@/utils/notifications';

const DELAY_PRESETS = [
  { label: '1 分钟', seconds: 60 },
  { label: '5 分钟', seconds: 300 },
  { label: '15 分钟', seconds: 900 },
  { label: '30 分钟', seconds: 1800 },
] as const;

function formatCallStatus(status: UrgentCallRecord['status']): {
  label: string;
  tone: 'accent' | 'neutral';
} {
  switch (status) {
    case 'ringing':
      return { label: '响铃中', tone: 'accent' };
    case 'scheduled':
      return { label: '待呼入', tone: 'accent' };
    case 'snoozed':
      return { label: '已延后', tone: 'accent' };
    case 'answered':
      return { label: '已接听', tone: 'neutral' };
    case 'declined':
      return { label: '已挂断', tone: 'neutral' };
    case 'missed':
      return { label: '未接听', tone: 'neutral' };
    case 'cancelled':
      return { label: '已取消', tone: 'neutral' };
  }
}

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function UrgentCallSettingsSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<UrgentCallsPayload>({
    active_ringing: [],
    upcoming: [],
    recent: [],
  });
  const [busyMode, setBusyMode] = useState<'instant' | 'lock5s' | 'schedule' | null>(null);
  const [customTitle, setCustomTitle] = useState('');
  const [customBriefing, setCustomBriefing] = useState('');
  const [delaySeconds, setDelaySeconds] = useState<number>(300);

  const loadCalls = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const res = await fetchUrgentCalls(workspaceId);
      setData(res);
    } catch {
      // non-fatal
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (!visible || !workspaceId) return;
    let cancelled = false;
    void fetchUrgentCalls(workspaceId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [visible, workspaceId]);

  const handleInstantDemo = useCallback(async () => {
    if (!workspaceId || busyMode) return;
    triggerLightHaptic();
    setBusyMode('instant');
    try {
      const res = await triggerUrgentCall(workspaceId, {
        title: '三(2)班 10 分钟后上课 · 教案已备好',
        briefing:
          '老师您好，还有 10 分钟就要上三(2)班的课，您的分层随堂练习和板书提纲已经就绪。需要我现在把重点提醒念给您听，或者帮您记一条课前事项吗？',
        urgency: 'urgent',
        category: 'class_soon',
        delaySeconds: 0,
      });
      onClose();
      // Wait 240ms so iOS fully dismisses this sheet before presenting the full-screen incoming call modal
      setTimeout(() => {
        emitLocalUrgentCall(res.call);
      }, 240);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发起模拟来电失败', 'error');
    } finally {
      setBusyMode(null);
    }
  }, [busyMode, onClose, showToast, workspaceId]);

  const handleLockScreen5sDemo = useCallback(async () => {
    if (!workspaceId || busyMode) return;
    triggerLightHaptic();
    setBusyMode('lock5s');
    try {
      const perm = await ensureNotificationSetup(workspaceId, { prompt: true });
      if (perm !== 'granted') {
        showToast('请先在 iPhone「设置 → EduPi → 通知」开启通知与时效性通知', 'warning');
        return;
      }
      const diag = await getNotificationDiagnostics();
      const callTitle = '紧急教学来电测试（5 秒后响铃）';
      const callBriefing =
        '老师您好，这是小派锁屏紧急来电测试。您已成功接听并连入实时语音，现在可以直接和我说话。';
      const res = await triggerUrgentCall(workspaceId, {
        title: callTitle,
        briefing: callBriefing,
        urgency: 'critical',
        category: 'manual',
        delaySeconds: 5,
      });

      // Immediately surface Lock Screen & Dynamic Island urgent-call card so tapping on Lock Screen answers in 1 tap!
      startOrUpdateAiLiveActivity({
        sessionId: res.call.call_id,
        activityKind: 'urgent_call',
        status: 'running',
        taskTitle: callTitle,
        stepText: '5 秒后响铃呼入 · 锁屏点此卡片或通知即可直接接听通话',
        runnerLabel: '紧急来电',
        progress: 1,
      });

      // If no APNs token is registered (e.g. simulator or first launch), schedule matching local Time-Sensitive banner
      if (!diag.apnsRegistered) {
        await Notifications.scheduleNotificationAsync({
          identifier: `edupi-urgent-${res.call.call_id}`,
          content: {
            title: res.call.caller_name,
            body: `${callTitle} · 点击或长按「接听小派」直接通话`,
            sound: 'edupi-ringtone.wav',
            interruptionLevel: 'timeSensitive',
            categoryIdentifier: URGENT_CALL_CATEGORY_ID,
            data: {
              type: 'urgent_call',
              callId: res.call.call_id,
              callerName: res.call.caller_name,
              callTitle,
              briefing: callBriefing,
              urgency: 'critical',
              categoryKey: 'manual',
            },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
            seconds: 5,
          },
        });
      }

      triggerSuccessHaptic();
      showToast('已排程！请立刻锁屏或回桌面，5 秒后小派将响铃呼入', 'success');
      void loadCalls();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '锁屏测试排程失败', 'error');
    } finally {
      setBusyMode(null);
    }
  }, [busyMode, loadCalls, showToast, workspaceId]);

  const handleScheduleCustom = useCallback(async () => {
    if (!workspaceId || busyMode) return;
    const cleanTitle = customTitle.trim();
    if (!cleanTitle) {
      showToast('请输入来电标题', 'warning');
      return;
    }
    triggerLightHaptic();
    setBusyMode('schedule');
    try {
      await ensureNotificationSetup(workspaceId, { prompt: true });
      await triggerUrgentCall(workspaceId, {
        title: cleanTitle,
        briefing:
          customBriefing.trim() ||
          `老师您好，您预约的紧急来电「${cleanTitle}」时间到了，请问现在需要我怎么配合处理？`,
        urgency: 'urgent',
        category: 'manual',
        delaySeconds,
      });
      triggerSuccessHaptic();
      setCustomTitle('');
      setCustomBriefing('');
      showToast(`已预约 ${Math.round(delaySeconds / 60)} 分钟后呼入`, 'success');
      await loadCalls();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '预约紧急来电失败', 'error');
    } finally {
      setBusyMode(null);
    }
  }, [busyMode, customBriefing, customTitle, delaySeconds, loadCalls, showToast, workspaceId]);

  const handleCancelUpcoming = useCallback(
    async (callId: string) => {
      if (!workspaceId) return;
      triggerLightHaptic();
      try {
        await respondUrgentCall(workspaceId, { callId, decision: 'cancel' });
        showToast('已取消该预约来电', 'info');
        await loadCalls();
      } catch {
        showToast('取消失败', 'error');
      }
    },
    [loadCalls, showToast, workspaceId],
  );

  return (
    <Sheet visible={visible} title="小派紧急来电" onClose={onClose}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.xl }}>
        {/* 1. Instant & 5s Lock Screen Real-Device Test */}
        <View style={{ gap: spacing.sm }}>
          <SectionHeader title="立即体验（仿微信语音呼入）" />
          <View
            style={[
              styles.heroCard,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.separator,
                borderRadius: radii.lg,
              },
            ]}>
            <View style={styles.heroHeader}>
              <View style={[styles.iconBadge, { backgroundColor: colors.accentSoft }]}>
                <SymbolIcon name="phone.badge.waveform.fill" size={20} color={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                  接听后小派先开口汇报，直接语音对话
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted, marginTop: 2 }]}>
                  支持 Time-Sensitive 锁屏强提醒与专属来电铃声，随时也可在聊天里让小派预约来电。
                </Text>
              </View>
            </View>

            <View style={{ gap: spacing.xs, marginTop: spacing.xs }}>
              <Button
                title={busyMode === 'instant' ? '正在拨通…' : '立即模拟一通紧急来电'}
                variant="primary"
                icon="phone.fill"
                fullWidth
                disabled={busyMode !== null}
                onPress={() => void handleInstantDemo()}
              />
              <Button
                title={busyMode === 'lock5s' ? '正在排程…' : '5 秒后锁屏来电测试（点后锁屏）'}
                variant="secondary"
                icon="lock.fill"
                fullWidth
                disabled={busyMode !== null}
                onPress={() => void handleLockScreen5sDemo()}
              />
            </View>
          </View>
        </View>

        {/* 2. Quick Schedule Form */}
        <View style={{ gap: spacing.sm }}>
          <SectionHeader title="预约一通紧急来电" />
          <View
            style={[
              styles.formCard,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.separator,
                borderRadius: radii.lg,
                gap: spacing.sm,
              },
            ]}>
            <TextInput
              value={customTitle}
              onChangeText={setCustomTitle}
              placeholder="例如：提醒收物理实验报告 / 家长会前确认"
              placeholderTextColor={colors.textDim}
              style={[
                styles.input,
                typography.subheadline,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.separator,
                  borderRadius: radii.md,
                },
              ]}
            />
            <TextInput
              value={customBriefing}
              onChangeText={setCustomBriefing}
              placeholder="可选：接听后小派要口头汇报的具体内容"
              placeholderTextColor={colors.textDim}
              multiline
              numberOfLines={2}
              style={[
                styles.input,
                typography.footnote,
                {
                  minHeight: 60,
                  textAlignVertical: 'top',
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.separator,
                  borderRadius: radii.md,
                },
              ]}
            />
            <View style={styles.presetRow}>
              {DELAY_PRESETS.map((preset) => {
                const active = delaySeconds === preset.seconds;
                return (
                  <Pressable
                    key={preset.seconds}
                    onPress={() => {
                      triggerLightHaptic();
                      setDelaySeconds(preset.seconds);
                    }}
                    style={[
                      styles.presetChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.surface,
                        borderColor: active ? colors.accent : colors.separator,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        {
                          color: active ? colors.accent : colors.textMuted,
                          fontWeight: active ? '700' : '500',
                        },
                      ]}>
                      {preset.label}后
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Button
              title={busyMode === 'schedule' ? '预约中…' : '预约呼入'}
              variant="secondary"
              icon="alarm.fill"
              fullWidth
              disabled={busyMode !== null || !customTitle.trim()}
              onPress={() => void handleScheduleCustom()}
            />
          </View>
        </View>

        {/* 3. Upcoming Scheduled / Snoozed Calls */}
        {data.upcoming.length > 0 ? (
          <View style={{ gap: spacing.xs }}>
            <SectionHeader title={`待呼入队列（${data.upcoming.length}）`} />
            <GroupedList variant="flat">
              {data.upcoming.map((item) => (
                <Row
                  key={item.call_id}
                  title={item.title}
                  subtitle={`${formatShortTime(item.scheduled_for)} · ${item.briefing.slice(0, 32)}`}
                  icon="alarm.fill"
                  iconTone="accent"
                  trailing={
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void handleCancelUpcoming(item.call_id)}
                      style={{ paddingHorizontal: 10, paddingVertical: 5 }}>
                      <Text style={[typography.caption1, { color: colors.danger, fontWeight: '600' }]}>
                        取消
                      </Text>
                    </Pressable>
                  }
                />
              ))}
            </GroupedList>
          </View>
        ) : null}

        {/* 4. Recent Urgent Call Log */}
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="最近紧急来电记录" />
          {loading && data.recent.length === 0 ? (
            <ActivityIndicator size="small" color={colors.accent} style={{ marginVertical: 14 }} />
          ) : data.recent.length === 0 ? (
            <Text style={[typography.footnote, { color: colors.textMuted, paddingHorizontal: 4 }]}>
              暂无来电记录。点上方按钮即可立刻体验小派来电。
            </Text>
          ) : (
            <GroupedList variant="flat">
              {data.recent.slice(0, 8).map((item) => {
                const st = formatCallStatus(item.status);
                return (
                  <Row
                    key={item.call_id}
                    title={item.title}
                    subtitle={formatShortTime(item.updated_at || item.created_at)}
                    icon="phone.arrow.down.left"
                    trailing={<Pill label={st.label} tone={st.tone} />}
                  />
                );
              })}
            </GroupedList>
          )}
        </View>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formCard: {
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
});
