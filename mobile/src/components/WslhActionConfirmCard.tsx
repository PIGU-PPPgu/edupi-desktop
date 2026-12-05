import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { type SFSymbol } from 'expo-symbols';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  wslhApi,
  type WslhPendingAction,
  type WslhPraiseCategory,
  type WslhTaskType,
} from '@/api/wslh';
import { wslhKeys } from '@/api/wslh/queries';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  SymbolIcon,
  TactilePushButton,
  TransferGlowOverlay,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { getTodayIso } from '@/utils/date';

type ActionExecStatus = 'pending' | 'executing' | 'confirmed' | 'cancelled';

const actionStatusStore = new Map<string, ActionExecStatus>();
const actionListeners = new Set<() => void>();

function getActionStatus(actionId: string): ActionExecStatus {
  return actionStatusStore.get(actionId) || 'pending';
}

function setActionStatusGlobal(actionId: string, next: ActionExecStatus): void {
  actionStatusStore.set(actionId, next);
  actionListeners.forEach((fn) => fn());
}

function useActionStatusSync(actionIds: string[]): Record<string, ActionExecStatus> {
  const [, setTick] = useState(0);

  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    actionListeners.add(listener);
    return () => {
      actionListeners.delete(listener);
    };
  }, []);

  const map: Record<string, ActionExecStatus> = {};
  for (const id of actionIds) {
    map[id] = getActionStatus(id);
  }
  return map;
}

const KIND_META: Record<WslhPendingAction['kind'], { label: string; icon: SFSymbol }> = {
  behavior_points: { label: '行为积分', icon: 'star.circle' },
  quick_note: { label: '随手留痕', icon: 'note.text' },
  followup: { label: '待跟进事项', icon: 'phone.badge.checkmark' },
  risk_record: { label: '风险处置进展', icon: 'exclamationmark.shield' },
  notice_task: { label: '班级通知/收集', icon: 'megaphone' },
  praise: { label: '成长表扬', icon: 'hands.clap' },
  duty_verify: { label: '值日验收', icon: 'checklist' },
  seat_swap: { label: '互换座位', icon: 'rectangle.grid.3x2' },
};

const VALID_KINDS = new Set<WslhPendingAction['kind']>([
  'behavior_points',
  'quick_note',
  'followup',
  'risk_record',
  'notice_task',
  'praise',
  'duty_verify',
  'seat_swap',
]);

const VALID_PRAISE_CATS = new Set<WslhPraiseCategory>([
  'learning_progress',
  'responsibility',
  'peer_help',
  'labor',
  'sports',
  'arts',
  'class_contribution',
]);

export function extractWslhActionsFromMarkdown(content: string): {
  cleanMarkdown: string;
  actions: WslhPendingAction[];
} {
  if (!content || !content.includes('```edupi-action')) {
    return { cleanMarkdown: content, actions: [] };
  }
  const actions: WslhPendingAction[] = [];
  const cleanMarkdown = content
    .replace(/```edupi-action\s*\n([\s\S]*?)```/gu, (fullMatch, jsonBody: string) => {
      try {
        const parsed = JSON.parse(jsonBody.trim()) as Partial<WslhPendingAction>;
        if (
          parsed &&
          typeof parsed.actionId === 'string' &&
          parsed.actionId.trim() &&
          typeof parsed.kind === 'string' &&
          VALID_KINDS.has(parsed.kind as WslhPendingAction['kind']) &&
          typeof parsed.title === 'string' &&
          parsed.payload &&
          typeof parsed.payload === 'object'
        ) {
          actions.push({
            actionId: parsed.actionId.trim(),
            kind: parsed.kind as WslhPendingAction['kind'],
            title: parsed.title.trim(),
            summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
            className: typeof parsed.className === 'string' ? parsed.className : undefined,
            classId: typeof parsed.classId === 'string' ? parsed.classId : undefined,
            payload: parsed.payload as Record<string, unknown>,
          });
          return '';
        }
      } catch {
        // Keep malformed block untouched
      }
      return fullMatch;
    })
    .replace(/\n{3,}/gu, '\n\n')
    .trim();

  return { cleanMarkdown, actions };
}

async function executeWslhPendingAction(
  action: WslhPendingAction,
  targetClassId: string,
  qc: QueryClient,
): Promise<void> {
  const p = action.payload;
  if (action.kind === 'behavior_points') {
    const studentIds = Array.isArray(p.studentIds)
      ? p.studentIds.filter((s): s is string => typeof s === 'string' && s.length > 0)
      : [];
    const rawPts = Math.round(Number(p.points));
    const safePoints =
      Number.isFinite(rawPts) && rawPts !== 0 ? Math.max(-20, Math.min(20, rawPts)) : 1;
    await wslhApi.behavior.create({
      classId: targetClassId,
      studentIds,
      behaviorKey:
        typeof p.behaviorKey === 'string' && p.behaviorKey.trim()
          ? p.behaviorKey.trim()
          : 'other',
      behaviorLabel: typeof p.behaviorLabel === 'string' ? p.behaviorLabel : action.title,
      points: safePoints,
      fact: typeof p.fact === 'string' ? p.fact : '',
      occurredAt: typeof p.occurredAt === 'string' ? p.occurredAt : getTodayIso(),
      requestToken: action.actionId,
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['wslh', 'behavior-list', targetClassId] }),
      qc.invalidateQueries({ queryKey: wslhKeys.behaviorSummary(targetClassId) }),
      qc.invalidateQueries({ queryKey: ['wslh', 'student-profile', targetClassId] }),
    ]);
  } else if (action.kind === 'quick_note') {
    await wslhApi.moments.add({
      classId: targetClassId,
      content: typeof p.content === 'string' ? p.content : action.summary,
      tag: typeof p.tag === 'string' ? p.tag : '工作记录',
      studentId: typeof p.studentId === 'string' ? p.studentId : undefined,
      studentName: typeof p.studentName === 'string' ? p.studentName : undefined,
      requestToken: action.actionId,
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: wslhKeys.moments(targetClassId) }),
      qc.invalidateQueries({ queryKey: ['wslh', 'student-profile', targetClassId] }),
    ]);
  } else if (action.kind === 'followup') {
    await wslhApi.followup.create({
      classId: targetClassId,
      studentId: typeof p.studentId === 'string' ? p.studentId : undefined,
      studentName: typeof p.studentName === 'string' ? p.studentName : '学生',
      reason: typeof p.reason === 'string' ? p.reason : action.summary,
      priority:
        p.priority === 'high' || p.priority === 'low' || p.priority === 'medium'
          ? p.priority
          : 'medium',
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['wslh', 'followups', targetClassId] }),
      qc.invalidateQueries({ queryKey: wslhKeys.dashboard(targetClassId) }),
    ]);
  } else if (action.kind === 'risk_record') {
    const riskId = typeof p.riskId === 'string' ? p.riskId : '';
    if (!riskId) throw new Error('提案中缺少风险台账 ID');
    await wslhApi.risk.addRecord({
      classId: targetClassId,
      riskId,
      recordAction: typeof p.recordAction === 'string' ? p.recordAction : '家校沟通与跟进',
      content: typeof p.content === 'string' ? p.content : action.summary,
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: wslhKeys.risks(targetClassId) }),
      qc.invalidateQueries({ queryKey: wslhKeys.riskDetail(targetClassId, riskId) }),
    ]);
  } else if (action.kind === 'notice_task') {
    const type: WslhTaskType = p.type === 'collection' ? 'collection' : 'notice';
    await wslhApi.task.create({
      classId: targetClassId,
      type,
      title: typeof p.title === 'string' ? p.title : action.title,
      desc: typeof p.desc === 'string' ? p.desc : action.summary,
      deadline: typeof p.deadline === 'string' ? p.deadline : undefined,
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: wslhKeys.tasks(targetClassId) }),
      qc.invalidateQueries({ queryKey: wslhKeys.dashboard(targetClassId) }),
    ]);
  } else if (action.kind === 'praise') {
    const studentIds = Array.isArray(p.studentIds)
      ? p.studentIds.filter((s): s is string => typeof s === 'string' && s.length > 0)
      : [];
    const rawCat = typeof p.category === 'string' ? p.category : 'learning_progress';
    const category: WslhPraiseCategory = VALID_PRAISE_CATS.has(rawCat as WslhPraiseCategory)
      ? (rawCat as WslhPraiseCategory)
      : 'learning_progress';
    await wslhApi.praise.create({
      classId: targetClassId,
      studentIds,
      category,
      fact: typeof p.fact === 'string' ? p.fact : action.summary,
      occurredAt: typeof p.occurredAt === 'string' ? p.occurredAt : getTodayIso(),
      includeInGrowthReport: p.includeInGrowthReport !== false,
      requestToken: action.actionId,
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: wslhKeys.praiseList(targetClassId) }),
      qc.invalidateQueries({ queryKey: wslhKeys.praiseStats(targetClassId) }),
      qc.invalidateQueries({ queryKey: ['wslh', 'student-profile', targetClassId] }),
    ]);
  } else if (action.kind === 'duty_verify') {
    const result = p.result === 'rework' ? 'rework' : 'qualified';
    await wslhApi.duty.markComplete({
      classId: targetClassId,
      date: typeof p.date === 'string' ? p.date : getTodayIso(),
      result,
      note: typeof p.note === 'string' ? p.note : undefined,
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: wslhKeys.dutyToday(targetClassId) }),
      qc.invalidateQueries({ queryKey: wslhKeys.dutySchedule(targetClassId) }),
    ]);
  } else if (action.kind === 'seat_swap') {
    const studentIdA = typeof p.studentIdA === 'string' ? p.studentIdA : '';
    const studentIdB = typeof p.studentIdB === 'string' ? p.studentIdB : '';
    if (!studentIdA || !studentIdB) throw new Error('换座提案中缺少学生 ID');
    await wslhApi.seating.swap({
      classId: targetClassId,
      studentIdA,
      studentIdB,
    });
    await Promise.all([
      qc.invalidateQueries({ queryKey: wslhKeys.seating(targetClassId) }),
      qc.invalidateQueries({ queryKey: wslhKeys.students(targetClassId) }),
    ]);
  }
}

interface WslhActionConfirmCardProps {
  action: WslhPendingAction;
}

export function WslhActionConfirmCard({ action }: WslhActionConfirmCardProps) {
  const { colors, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const { linked, activeClassId } = useWslhSession();

  const statusMap = useActionStatusSync([action.actionId]);
  const status = statusMap[action.actionId] || 'pending';
  const [errorText, setErrorText] = useState<string | null>(null);

  const meta: { label: string; icon: SFSymbol } =
    KIND_META[action.kind] || { label: '班务写入', icon: 'checkmark.shield' };
  const targetClassId = action.classId || activeClassId;

  const handleConfirm = async () => {
    if (!linked || !targetClassId) {
      triggerErrorHaptic();
      showToast('请先绑定万事留痕账号并选择班级', 'warning');
      return;
    }
    if (status === 'executing' || status === 'confirmed') return;
    setErrorText(null);
    setActionStatusGlobal(action.actionId, 'executing');
    try {
      await executeWslhPendingAction(action, targetClassId, qc);
      setActionStatusGlobal(action.actionId, 'confirmed');
      triggerSuccessHaptic();
      showToast(`已写入万事留痕：${action.title}`, 'success');
    } catch (err) {
      setActionStatusGlobal(action.actionId, 'pending');
      triggerErrorHaptic();
      const msg = err instanceof Error ? err.message : '写入万事留痕失败';
      setErrorText(msg);
      showToast(msg, 'error');
    }
  };

  return (
    <Card padding="md" style={{ marginTop: spacing.xs, position: 'relative' }}>
      <TransferGlowOverlay active={status === 'confirmed'} />
      <View style={{ gap: spacing.sm }}>
        <View style={styles.headerRow}>
          <SymbolIcon
            name={meta.icon}
            size={14}
            color={status === 'confirmed' ? colors.textMuted : colors.accent}
          />
          <Pill
            label={meta.label}
            tone={status === 'confirmed' || status === 'cancelled' ? 'neutral' : 'accent'}
          />
          {action.className ? <Pill label={action.className} tone="neutral" /> : null}
          <View style={{ flex: 1 }} />
          <Text style={[typography.caption1, { color: colors.textDim }]}>
            {status === 'confirmed'
              ? '已写入'
              : status === 'cancelled'
                ? '已取消'
                : status === 'executing'
                  ? '写入中…'
                  : '待人工确认'}
          </Text>
        </View>

        <View style={{ gap: 4 }}>
          <Text style={[typography.headline, { color: colors.text }]}>{action.title}</Text>
          {action.summary ? (
            <Text style={[typography.footnote, { color: colors.textMuted }]}>{action.summary}</Text>
          ) : null}
        </View>

        {errorText ? (
          <Text style={[typography.caption1, { color: colors.danger }]}>{errorText}</Text>
        ) : null}

        {status === 'pending' || status === 'executing' ? (
          <View style={styles.actionsRow}>
            <View style={{ flex: 1 }}>
              <Button
                title="取消"
                variant="secondary"
                size="sm"
                disabled={status === 'executing'}
                onPress={() => {
                  triggerLightHaptic();
                  setActionStatusGlobal(action.actionId, 'cancelled');
                }}
                fullWidth
              />
            </View>
            <View style={{ flex: 2 }}>
              <Button
                title={status === 'executing' ? '写入中…' : '确认写入万事留痕'}
                size="sm"
                loading={status === 'executing'}
                disabled={status === 'executing'}
                onPress={() => void handleConfirm()}
                fullWidth
              />
            </View>
          </View>
        ) : status === 'confirmed' ? (
          <View style={styles.doneRow}>
            <SymbolIcon name="checkmark.circle.fill" size={14} color={colors.accent} />
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
              已通过本地安全凭证同步至万事留痕（与微信小程序一致）
            </Text>
          </View>
        ) : null}
      </View>
    </Card>
  );
}

/**
 * Renders 1..N Wslh action cards for a single AI reply.
 * When >= 2 actions are pending, adds a one-tap batch "Confirm All" tactile bar
 * so teachers can turn one spoken/typed sentence into multiple homeroom updates in 1 tap.
 */
export function WslhActionBatchGroup({ actions }: { actions: WslhPendingAction[] }) {
  const { colors, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const { linked, activeClassId } = useWslhSession();

  const statusMap = useActionStatusSync(actions.map((a) => a.actionId));
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchGlow, setBatchGlow] = useState(false);

  const pendingActions = actions.filter((a) => (statusMap[a.actionId] || 'pending') === 'pending');
  const confirmedCount = actions.filter((a) => statusMap[a.actionId] === 'confirmed').length;

  const handleConfirmAll = async () => {
    if (batchBusy || pendingActions.length === 0) return;
    if (!linked || !activeClassId) {
      triggerErrorHaptic();
      showToast('请先绑定万事留痕账号并选择班级', 'warning');
      return;
    }
    setBatchBusy(true);
    let okCount = 0;
    let failCount = 0;
    for (const act of pendingActions) {
      const targetClassId = act.classId || activeClassId;
      setActionStatusGlobal(act.actionId, 'executing');
      try {
        await executeWslhPendingAction(act, targetClassId, qc);
        setActionStatusGlobal(act.actionId, 'confirmed');
        okCount += 1;
      } catch {
        setActionStatusGlobal(act.actionId, 'pending');
        failCount += 1;
      }
    }
    setBatchBusy(false);
    if (okCount > 0 && failCount === 0) {
      setBatchGlow(true);
      setTimeout(() => setBatchGlow(false), 900);
      triggerSuccessHaptic();
      showToast(`已一键同步 ${okCount} 项班务至万事留痕`, 'success');
    } else if (okCount > 0 && failCount > 0) {
      triggerErrorHaptic();
      showToast(`已写入 ${okCount} 项，${failCount} 项失败请单独重试`, 'warning');
    } else {
      triggerErrorHaptic();
      showToast('批量写入失败，请检查网络后重试', 'error');
    }
  };

  return (
    <View style={{ gap: spacing.xs, marginTop: spacing.xs }}>
      {actions.map((act) => (
        <WslhActionConfirmCard key={act.actionId} action={act} />
      ))}

      {actions.length >= 2 && pendingActions.length >= 2 ? (
        <Card variant="tinted" padding="sm" style={{ position: 'relative', marginTop: 4 }}>
          <TransferGlowOverlay active={batchGlow} />
          <View style={{ gap: spacing.xs }}>
            <View style={styles.headerRow}>
              <SymbolIcon name="bolt.fill" size={13} color={colors.accent} />
              <Text style={[typography.caption1, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                已拆解 {actions.length} 项班务提案（已完成 {confirmedCount}/{actions.length}）
              </Text>
            </View>
            <TactilePushButton
              title={
                batchBusy
                  ? '正在逐项同步…'
                  : `一键全部确认写入（${pendingActions.length} 项）`
              }
              icon="checkmark.circle"
              loading={batchBusy}
              disabled={batchBusy}
              onPress={() => void handleConfirmAll()}
            />
          </View>
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  doneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
