import * as Notifications from 'expo-notifications';
import { type Href, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  useAckAllRemindersMutation,
  useAckReminderMutation,
  useDeleteReminderMutation,
  useProactiveRuleMutation,
  useProactiveTransparencyQuery,
  useRemindersQuery,
} from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  ListFoldFooter,
  Pill,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SwipeableRow,
  SymbolIcon,
  triggerLightHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';
import { formatShortDate, sortDatedItemsByProximity } from '@/utils/date';
import {
  getProactiveDomainLabel,
  isAgentProactiveReminder,
  splitProactiveReminderBody,
} from '@/utils/proactiveReminderHelpers';

interface ReminderInboxSheetProps {
  visible: boolean;
  onClose: () => void;
}

const PRESET_PROACTIVE_RULES = [
  '周末与节假日保持静默，不发常规提醒',
  '只在出现新的截止任务或近期考试变动时提醒',
  '学生常规日常表现无需推送，留待我主动查看',
] as const;

function formatDecisionTime(iso: string | null | undefined): string {
  if (!iso) return '尚未巡检';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(5, 16).replace('T', ' ');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  } catch {
    return iso.slice(5, 16);
  }
}

export function ReminderInboxSheet({ visible, onClose }: ReminderInboxSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'inbox' | 'diary'>('inbox');
  const [showHandled, setShowHandled] = useState(false);
  const [muteInput, setMuteInput] = useState('');
  const [ruleInput, setRuleInput] = useState('');
  const remindersQuery = useRemindersQuery(visible);
  const transparencyQuery = useProactiveTransparencyQuery(visible && activeTab === 'diary');
  const proactiveRuleMutation = useProactiveRuleMutation();
  const ackMutation = useAckReminderMutation();
  const ackAllMutation = useAckAllRemindersMutation();
  const deleteMutation = useDeleteReminderMutation();

  const reminders = remindersQuery.data ?? [];
  const pending = sortDatedItemsByProximity(
    reminders.filter((r) => !r.acknowledged_at),
    (r) => r.due_at || r.created_at,
    { getTitle: (r) => r.title },
  );
  const handled = sortDatedItemsByProximity(
    reminders.filter((r) => Boolean(r.acknowledged_at)),
    (r) => r.due_at || r.created_at,
    { getTitle: (r) => r.title },
  );
  const paginatedPending = usePaginatedList(pending, { initialSize: 6, pageSize: 6 });
  const paginatedHandled = usePaginatedList(handled, { initialSize: 6, pageSize: 6 });

  const handleToggleAck = async (reminderId: string, nextAck: boolean) => {
    try {
      await ackMutation.mutateAsync({ reminderId, acknowledged: nextAck });
      triggerSuccessHaptic();
      showToast(nextAck ? '已标为已读' : '已恢复待处理', 'success');
    } catch {
      showToast('更新提醒状态失败', 'error');
    }
  };

  const handleAckAll = async () => {
    if (ackAllMutation.isPending || pending.length === 0) return;
    try {
      await ackAllMutation.mutateAsync();
      triggerSuccessHaptic();
      showToast('已全部已读，呼吸灯已熄灭', 'success');
    } catch {
      showToast('批量已读失败，请重试', 'error');
    }
  };

  const handleDelete = async (reminderId: string, isLessLikeThis = false) => {
    try {
      await deleteMutation.mutateAsync(reminderId);
      triggerLightHaptic();
      showToast(
        isLessLikeThis ? '已收起，小派会减少此类与该对象的打扰' : '已删除提醒',
        isLessLikeThis ? 'success' : 'info',
      );
    } catch {
      showToast('删除提醒失败', 'error');
    }
  };

  const handleResetDomainFatigue = async (domain: string) => {
    try {
      await proactiveRuleMutation.mutateAsync({ op: 'reset_domain_fatigue', target: domain });
      triggerLightHaptic();
      showToast(`已恢复「${getProactiveDomainLabel(domain)}」的正常关注`, 'info');
    } catch {
      showToast('恢复提醒频率失败', 'error');
    }
  };

  const handleSnoozeOneHour = async (item: (typeof reminders)[number]) => {
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: item.title,
          body: item.body || '点击返回 EduPi 处理该事项',
          sound: 'edupi-chime.wav',
          data: {
            ...(item.task_id ? { taskId: item.task_id } : {}),
            ...(item.session_id ? { sessionId: item.session_id } : {}),
            taskTitle: item.title.replace(/^待办提醒：/, ''),
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: 3600,
        },
      });
      triggerSuccessHaptic();
      showToast('已延后 1 小时再响铃提醒', 'info');
    } catch {
      showToast('延后提醒失败，请检查通知权限', 'warning');
    }
  };

  const handleAddMuteTarget = async () => {
    const clean = muteInput.trim();
    if (!clean) return;
    try {
      await proactiveRuleMutation.mutateAsync({
        op: 'mute_entity',
        target: clean,
        reason: '老师在免打扰面板中手动屏蔽',
      });
      setMuteInput('');
      triggerSuccessHaptic();
      showToast(`已将「${clean}」加入免打扰名单`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '添加免打扰失败', 'error');
    }
  };

  const handleUnmuteTarget = async (target: string) => {
    try {
      await proactiveRuleMutation.mutateAsync({ op: 'unmute_entity', target });
      triggerLightHaptic();
      showToast(`已恢复对「${target}」的关注`, 'info');
    } catch {
      showToast('取消免打扰失败', 'error');
    }
  };

  const handleAddProactiveRule = async (ruleText: string) => {
    const clean = ruleText.trim();
    if (!clean) return;
    try {
      await proactiveRuleMutation.mutateAsync({ op: 'add_rule', rule: clean });
      setRuleInput('');
      triggerSuccessHaptic();
      showToast('已保存提醒规则，小派巡检将严格遵守', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存规则失败', 'error');
    }
  };

  const handleRemoveProactiveRule = async (ruleText: string) => {
    try {
      await proactiveRuleMutation.mutateAsync({ op: 'remove_rule', rule: ruleText });
      triggerLightHaptic();
      showToast('已移除该条提醒规则', 'info');
    } catch {
      showToast('移除规则失败', 'error');
    }
  };

  const diary = transparencyQuery.data;

  return (
    <Sheet
      visible={visible}
      title="提醒与免打扰中心"
      onClose={onClose}
      trailingLabel={
        activeTab === 'diary'
          ? '刷新'
          : pending.length > 0
            ? '全部已读'
            : '刷新'
      }
      onTrailingPress={() => {
        if (activeTab === 'diary') {
          void transparencyQuery.refetch();
        } else if (pending.length > 0) {
          void handleAckAll();
        } else {
          void remindersQuery.refetch();
        }
      }}>
      <View style={{ gap: spacing.md }}>
        <SegmentedControl
          value={activeTab}
          onChange={(next) => {
            triggerLightHaptic();
            setActiveTab(next as 'inbox' | 'diary');
          }}
          options={[
            { value: 'inbox', label: pending.length > 0 ? `收件箱 (${pending.length})` : '收件箱' },
            { value: 'diary', label: '静默日记与免打扰' },
          ]}
        />

        {activeTab === 'diary' ? (
          transparencyQuery.isLoading ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={3} />
            </View>
          ) : (
            <View style={{ gap: spacing.md }}>
              {/* Status overview card */}
              <Card variant="soft" padding="sm">
                <View style={{ gap: 6 }}>
                  <View style={styles.rowHeader}>
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                      小派主动巡检状态
                    </Text>
                    <Pill
                      label={diary?.quiet_now ? '当前静默时段' : '正常低打扰巡检'}
                      tone={diary?.quiet_now ? 'neutral' : 'accent'}
                    />
                  </View>
                  <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                    今日主动发声 {diary?.notified_today_count ?? 0} / {diary?.daily_max ?? 2} 次 ·{' '}
                    {diary?.quiet_hours_label || '21:30–07:30 及周末自动静默'}
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    最近一次自主巡检：{formatDecisionTime(diary?.last_checkin_at)}
                  </Text>
                  {/* M121: Adaptive anti-fatigue telemetry strip */}
                  <View style={[styles.adaptiveMetricStrip, { borderTopColor: colors.separator }]}>
                    <View style={styles.adaptiveMetricCell}>
                      <Text style={[typography.subheadline, { color: colors.accent, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                        {diary?.blocked_guardrail_count ?? 0}
                      </Text>
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>拦截重复打扰</Text>
                    </View>
                    <View style={[styles.adaptiveMetricDivider, { backgroundColor: colors.separator }]} />
                    <View style={styles.adaptiveMetricCell}>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                        {(diary?.active_cooldowns?.length ?? 0) + (diary?.active_entity_cooldowns_count ?? 0)}
                      </Text>
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>冷却中话题/对象</Text>
                    </View>
                    <View style={[styles.adaptiveMetricDivider, { backgroundColor: colors.separator }]} />
                    <View style={styles.adaptiveMetricCell}>
                      <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                        {diary?.fatigued_domains?.length ?? 0}
                      </Text>
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>自动降频类别</Text>
                    </View>
                  </View>
                </View>
              </Card>

              {/* M121: Auto-fatigued domains with 1-tap restore */}
              {(diary?.fatigued_domains?.length ?? 0) > 0 ? (
                <View style={{ gap: 6 }}>
                  <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                    已自动降频的类别（连续收起 3 次后静默 14 天）
                  </Text>
                  <View style={styles.chipWrap}>
                    {(diary?.fatigued_domains ?? []).map((fd) => (
                      <Pressable
                        key={fd.domain}
                        accessibilityRole="button"
                        onPress={() => void handleResetDomainFatigue(fd.domain)}
                        style={[
                          styles.muteChip,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.accentBorder,
                            borderRadius: radii.pill,
                          },
                        ]}>
                        <SymbolIcon name="moon.zzz.fill" size={11} color={colors.accent} />
                        <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                          {getProactiveDomainLabel(fd.domain)} · 点此恢复
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* Muted Entities Governance */}
              <View style={{ gap: 8 }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                  免打扰名单（不再重复推送对应学生或事项）
                </Text>
                <View style={styles.inlineInputRow}>
                  <TextInput
                    value={muteInput}
                    onChangeText={setMuteInput}
                    placeholder="输入学生姓名或事项关键词"
                    placeholderTextColor={colors.textDim}
                    style={[
                      typography.footnote,
                      styles.compactInput,
                      {
                        color: colors.text,
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                      },
                    ]}
                  />
                  <Button
                    title="屏蔽"
                    size="sm"
                    disabled={!muteInput.trim() || proactiveRuleMutation.isPending}
                    onPress={() => void handleAddMuteTarget()}
                  />
                </View>
                {(diary?.muted_entities ?? []).length > 0 ? (
                  <View style={styles.chipWrap}>
                    {(diary?.muted_entities ?? []).map((item) => (
                      <Pressable
                        key={`${item.target}-${item.muted_at}`}
                        accessibilityRole="button"
                        onPress={() => void handleUnmuteTarget(item.target)}
                        style={[
                          styles.ruleChip,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.border,
                            borderRadius: radii.pill,
                          },
                        ]}>
                        <Text style={[typography.caption1, { color: colors.text }]}>
                          {item.target}
                        </Text>
                        <SymbolIcon name="xmark.circle.fill" size={13} color={colors.textDim} />
                      </Pressable>
                    ))}
                  </View>
                ) : (
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    当前无手动免打扰对象，可在上方添加或在聊天中直接告诉小派。
                  </Text>
                )}
              </View>

              {/* Teacher Proactive Rules */}
              <View style={{ gap: 8 }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                  我的提醒原则（小派每次巡检都会优先遵循）
                </Text>
                <View style={styles.chipWrap}>
                  {PRESET_PROACTIVE_RULES.map((preset) => {
                    const already = (diary?.teacher_rules ?? []).includes(preset);
                    return (
                      <Pressable
                        key={preset}
                        accessibilityRole="button"
                        disabled={already || proactiveRuleMutation.isPending}
                        onPress={() => void handleAddProactiveRule(preset)}
                        style={[
                          styles.ruleChip,
                          {
                            backgroundColor: already ? colors.accentSoft : colors.surfaceSoft,
                            borderColor: already ? colors.accent : colors.separator,
                            borderRadius: radii.pill,
                          },
                        ]}>
                        <SymbolIcon
                          name={already ? 'checkmark' : 'plus'}
                          size={11}
                          color={already ? colors.accent : colors.textMuted}
                        />
                        <Text
                          style={[
                            typography.caption2,
                            { color: already ? colors.accent : colors.textMuted },
                          ]}>
                          {preset}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.inlineInputRow}>
                  <TextInput
                    value={ruleInput}
                    onChangeText={setRuleInput}
                    placeholder="添加自定义规则（如：只提醒我高优先级作业）"
                    placeholderTextColor={colors.textDim}
                    style={[
                      typography.footnote,
                      styles.compactInput,
                      {
                        color: colors.text,
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                      },
                    ]}
                  />
                  <Button
                    title="添加"
                    size="sm"
                    variant="secondary"
                    disabled={!ruleInput.trim() || proactiveRuleMutation.isPending}
                    onPress={() => void handleAddProactiveRule(ruleInput)}
                  />
                </View>
                {(diary?.teacher_rules ?? []).length > 0 ? (
                  <View style={{ gap: 6 }}>
                    {(diary?.teacher_rules ?? []).map((rule) => (
                      <View
                        key={rule}
                        style={[
                          styles.ruleRow,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.separator,
                            borderRadius: radii.md,
                          },
                        ]}>
                        <Text style={[typography.caption1, { color: colors.text, flex: 1 }]}>
                          {rule}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          hitSlop={8}
                          onPress={() => void handleRemoveProactiveRule(rule)}>
                          <SymbolIcon name="trash" size={13} color={colors.textDim} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>

              {/* Transparent Agent Decision Diary */}
              <View style={{ gap: 8 }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
                  小派近期巡检透明日记（为什么保持静默 / 为什么提醒）
                </Text>
                {(diary?.recent_decisions ?? []).length === 0 ? (
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    暂无巡检决策记录，下一次巡检后会自动显示在此处。
                  </Text>
                ) : (
                  <View style={{ gap: 6 }}>
                    {(diary?.recent_decisions ?? []).slice(0, 10).map((entry, idx) => (
                      <View
                        key={`${entry.at}-${idx}`}
                        style={[
                          styles.diaryRow,
                          { borderBottomColor: colors.separator },
                        ]}>
                        <View style={styles.rowHeader}>
                          <Pill
                            label={
                              entry.decision === 'notify'
                                ? '发出提醒'
                                : entry.decision === 'blocked_by_guardrail'
                                  ? '冷却/静默拦截'
                                  : '选择保持静默'
                            }
                            tone={entry.decision === 'notify' ? 'accent' : 'neutral'}
                          />
                          <Text style={[typography.caption2, { color: colors.textDim }]}>
                            {formatDecisionTime(entry.at)}
                          </Text>
                        </View>
                        {entry.title ? (
                          <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                            {entry.title}
                          </Text>
                        ) : null}
                        <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 17 }]}>
                          {entry.reason}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            </View>
          )
        ) : remindersQuery.isLoading ? (
        <View style={{ gap: spacing.sm }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </View>
      ) : reminders.length === 0 ? (
        <EmptyState
          icon="bell"
          title="暂无待办提醒"
          message="在任意任务详情中点击「提醒我」，提醒会同步出现在这里并支持一键 AI 续聊。"
        />
      ) : (
        <View style={{ gap: spacing.lg }}>
          {pending.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  待处理（{pending.length}）
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={ackAllMutation.isPending}
                  onPress={() => void handleAckAll()}
                  style={[
                    styles.ackAllPill,
                    {
                      backgroundColor: colors.accentSoft,
                      borderColor: colors.accent,
                      opacity: ackAllMutation.isPending ? 0.6 : 1,
                    },
                  ]}>
                  <SymbolIcon name="checkmark.circle" size={12} color={colors.accent} />
                  <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                    {ackAllMutation.isPending ? '处理中…' : '全部已读'}
                  </Text>
                </Pressable>
              </View>
              {paginatedPending.visibleItems.map((item) => {
                const parsedBody = splitProactiveReminderBody(item.body);
                const isProactive = isAgentProactiveReminder(item.dedupe_key);
                return (
                <SwipeableRow
                  key={item.reminder_id}
                  leftSwipeAction={{
                    label: '已处理',
                    icon: 'checkmark.circle',
                    tone: 'success',
                    onTrigger: () => void handleToggleAck(item.reminder_id, true),
                  }}
                  rightSwipeAction={{
                    label: '1小时后',
                    icon: 'clock',
                    tone: 'warning',
                    onTrigger: () => void handleSnoozeOneHour(item),
                  }}>
                <View
                  style={[styles.cardRow, { borderBottomColor: colors.separator }]}>
                  <View style={styles.rowHeader}>
                    <Pill label={isProactive ? '小派主动提醒' : '待处理'} tone="accent" dot />
                    {item.due_at ? (
                      <Text style={[typography.caption1, { color: colors.textDim }]}>
                        {formatShortDate(item.due_at.slice(0, 10))}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[typography.body, { color: colors.text, fontWeight: '600' }]}>
                    {item.title}
                  </Text>
                  <Text style={[typography.footnote, { color: colors.textMuted }]}>
                    {parsedBody.mainBody}
                  </Text>
                  {parsedBody.whyNow ? (
                    <View
                      style={[
                        styles.whyNowBox,
                        {
                          backgroundColor: colors.accentSoft,
                          borderColor: colors.accentBorder,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <SymbolIcon name="lightbulb.fill" size={11} color={colors.accent} />
                      <Text style={[typography.caption2, { color: colors.accent, flex: 1, lineHeight: 16 }]}>
                        此刻提醒理由：{parsedBody.whyNow}
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.actionsRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        onClose();
                        router.push({
                          pathname: '/chat',
                          params: {
                            ...(item.task_id ? { taskId: item.task_id } : {}),
                            ...(item.session_id ? { sessionId: item.session_id } : {}),
                            taskTitle: item.title.replace(/^待办提醒：/, ''),
                          },
                        } as unknown as Href);
                      }}
                      style={styles.actionBtn}>
                      <SymbolIcon name="sparkles" size={13} color={colors.accent} />
                      <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                        AI 续聊
                      </Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void handleToggleAck(item.reminder_id, true)}
                      style={styles.actionBtn}>
                      <SymbolIcon name="checkmark.circle" size={13} color={colors.textMuted} />
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>已处理</Text>
                    </Pressable>

                    {isProactive ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void handleDelete(item.reminder_id, true)}
                        style={styles.actionBtn}>
                        <SymbolIcon name="bell.slash" size={13} color={colors.textMuted} />
                        <Text style={[typography.caption1, { color: colors.textMuted }]}>少提醒此类</Text>
                      </Pressable>
                    ) : null}

                    <View style={{ flex: 1 }} />
                    <Pressable
                      accessibilityRole="button"
                      hitSlop={8}
                      onPress={() => void handleDelete(item.reminder_id, false)}>
                      <SymbolIcon name="trash" size={13} color={colors.textDim} />
                    </Pressable>
                  </View>
                </View>
                </SwipeableRow>
                );
              })}
              <ListFoldFooter
                visibleCount={paginatedPending.visibleCount}
                totalCount={paginatedPending.totalCount}
                initialSize={paginatedPending.initialSize}
                nextStep={paginatedPending.nextStep}
                hasMore={paginatedPending.hasMore}
                canCollapse={paginatedPending.canCollapse}
                currentPage={paginatedPending.currentPage}
                totalPages={paginatedPending.totalPages}
                unitLabel="条提醒"
                onLoadMore={paginatedPending.loadMore}
                onCollapse={paginatedPending.collapse}
              />
            </View>
          ) : null}

          {handled.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              {pending.length === 0 && !showHandled ? (
                <Text style={[typography.footnote, { color: colors.textMuted, paddingVertical: 8 }]}>
                  暂无待处理提醒
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showHandled }}
                onPress={() => {
                  triggerLightHaptic();
                  setShowHandled((prev) => !prev);
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingVertical: 6,
                }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  {showHandled ? `收起已处理（${handled.length}）` : `查看已处理（${handled.length}）`}
                </Text>
                <SymbolIcon
                  name={showHandled ? 'chevron.up' : 'chevron.down'}
                  size={12}
                  color={colors.textDim}
                />
              </Pressable>
              {showHandled ? (
                <>
                  {paginatedHandled.visibleItems.map((item) => (
                    <View
                      key={item.reminder_id}
                      style={[styles.cardRow, { borderBottomColor: colors.separator, opacity: 0.72 }]}>
                      <Text style={[typography.subheadline, { color: colors.text }]}>{item.title}</Text>
                      <View style={styles.actionsRow}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleToggleAck(item.reminder_id, false)}>
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>恢复待办</Text>
                        </Pressable>
                        <View style={{ flex: 1 }} />
                        <Pressable
                          accessibilityRole="button"
                          hitSlop={8}
                          onPress={() => void handleDelete(item.reminder_id)}>
                          <SymbolIcon name="trash" size={13} color={colors.textDim} />
                        </Pressable>
                      </View>
                    </View>
                  ))}
                  <ListFoldFooter
                    visibleCount={paginatedHandled.visibleCount}
                    totalCount={paginatedHandled.totalCount}
                    initialSize={paginatedHandled.initialSize}
                    nextStep={paginatedHandled.nextStep}
                    hasMore={paginatedHandled.hasMore}
                    canCollapse={paginatedHandled.canCollapse}
                    currentPage={paginatedHandled.currentPage}
                    totalPages={paginatedHandled.totalPages}
                    unitLabel="条已处理"
                    onLoadMore={paginatedHandled.loadMore}
                    onCollapse={paginatedHandled.collapse}
                  />
                </>
              ) : null}
            </View>
          ) : null}
        </View>
      )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  cardRow: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 4,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  ackAllPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  inlineInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  compactInput: {
    flex: 1,
    minHeight: 38,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  ruleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  diaryRow: {
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  adaptiveMetricStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  adaptiveMetricCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  adaptiveMetricDivider: {
    width: StyleSheet.hairlineWidth,
    height: 22,
  },
  muteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  whyNowBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
