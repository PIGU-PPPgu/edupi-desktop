import * as Notifications from 'expo-notifications';
import { type Href, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  useAckAllRemindersMutation,
  useAckReminderMutation,
  useDeleteReminderMutation,
  useRemindersQuery,
} from '@/state/queries';
import { useTheme } from '@/theme';
import {
  EmptyState,
  ListFoldFooter,
  Pill,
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

interface ReminderInboxSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function ReminderInboxSheet({ visible, onClose }: ReminderInboxSheetProps) {
  const { colors, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const [showHandled, setShowHandled] = useState(false);
  const remindersQuery = useRemindersQuery(visible);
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

  const handleDelete = async (reminderId: string) => {
    try {
      await deleteMutation.mutateAsync(reminderId);
      triggerLightHaptic();
      showToast('已删除提醒', 'info');
    } catch {
      showToast('删除提醒失败', 'error');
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

  return (
    <Sheet
      visible={visible}
      title="提醒收件箱"
      onClose={onClose}
      trailingLabel={pending.length > 0 ? '全部已读' : '刷新'}
      onTrailingPress={() => (pending.length > 0 ? void handleAckAll() : void remindersQuery.refetch())}>
      {remindersQuery.isLoading ? (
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
              {paginatedPending.visibleItems.map((item) => (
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
                    <Pill label="待处理" tone="accent" dot />
                    {item.due_at ? (
                      <Text style={[typography.caption1, { color: colors.textDim }]}>
                        {formatShortDate(item.due_at.slice(0, 10))}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[typography.body, { color: colors.text, fontWeight: '600' }]}>
                    {item.title}
                  </Text>
                  <Text style={[typography.footnote, { color: colors.textMuted }]}>{item.body}</Text>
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
                      <Text style={[typography.caption1, { color: colors.textMuted }]}>标记已处理</Text>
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
                </SwipeableRow>
              ))}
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
});
