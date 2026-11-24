import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  useWslhAttendanceQuery,
  useWslhDashboardQuery,
  useWslhDutyTodayQuery,
  useWslhHomeworkListQuery,
  useWslhMarkDutyCompleteMutation,
  useWslhRisksQuery,
  useWslhStudentsQuery,
  useWslhSubmitAttendanceMutation,
} from '@/api/wslh/queries';
import type { WslhAttendanceStatus } from '@/api/wslh/types';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  SymbolIcon,
  TransferGlowOverlay,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard, formatHomeworkMissingGroupNotice } from '@/utils/copyTemplates';
import { getTodayIso } from '@/utils/date';

type CloseMode = 'morning' | 'dismissal';

interface HomeroomQuickCloseCardProps {
  onOpenAttendance: () => void;
  onOpenHomework: () => void;
  onOpenDuty: () => void;
  onOpenWorkspaceHomeroom: () => void;
  onOpenAiPrompt: (prompt: string) => void;
}

export function HomeroomQuickCloseCard({
  onOpenAttendance,
  onOpenHomework,
  onOpenDuty,
  onOpenWorkspaceHomeroom,
  onOpenAiPrompt,
}: HomeroomQuickCloseCardProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const wslh = useWslhSession();

  const todayIso = getTodayIso();
  const [mode, setMode] = useState<CloseMode>(() =>
    new Date().getHours() < 13 ? 'morning' : 'dismissal',
  );
  const [glow, setGlow] = useState(false);

  const dashQuery = useWslhDashboardQuery(wslh.linked);
  const studentsQuery = useWslhStudentsQuery(wslh.linked);
  const amAttQuery = useWslhAttendanceQuery(todayIso, 'am', wslh.linked);
  const dutyQuery = useWslhDutyTodayQuery(wslh.linked);
  const homeworkQuery = useWslhHomeworkListQuery(wslh.linked);
  const risksQuery = useWslhRisksQuery(wslh.linked);

  const submitAttMutation = useWslhSubmitAttendanceMutation();
  const markDutyMutation = useWslhMarkDutyCompleteMutation();

  const students = useMemo(
    () => (Array.isArray(studentsQuery.data) ? studentsQuery.data : []),
    [studentsQuery.data],
  );
  const amSubmitted = useMemo(
    () => (Array.isArray(amAttQuery.data) ? amAttQuery.data : []).some((r) => r.submitted === true),
    [amAttQuery.data],
  );
  const dutyDone = dutyQuery.data?.todayLog?.result === 'qualified';
  const dutyConfigured = dutyQuery.data?.configured !== false;

  const latestHomework = useMemo(() => {
    const list = Array.isArray(homeworkQuery.data) ? homeworkQuery.data : [];
    return list[0] ?? null;
  }, [homeworkQuery.data]);

  const latestMissingNames = useMemo(() => {
    if (!latestHomework?.statusMap) return [];
    const nameMap = new Map<string, string>();
    for (const s of students) {
      const sid = s._id || s.id || '';
      if (sid) nameMap.set(sid, s.name);
    }
    const missing: string[] = [];
    for (const [sid, status] of Object.entries(latestHomework.statusMap)) {
      if (/missing|unsubmitted|未交/i.test(String(status || ''))) {
        const name = nameMap.get(sid);
        if (name) missing.push(name);
      }
    }
    return missing;
  }, [latestHomework, students]);

  const activeRisksCount = useMemo(
    () => (risksQuery.data ?? []).filter((r) => r.status !== 'closed').length,
    [risksQuery.data],
  );
  const pendingNoticeAndColl =
    (dashQuery.data?.unconfirmedNotices ?? 0) + (dashQuery.data?.unsubmittedCollections ?? 0);
  const openFollowups = dashQuery.data?.openFollowups ?? 0;

  const triggerFlash = () => {
    setGlow(true);
    setTimeout(() => setGlow(false), 850);
  };

  const handleQuickAllPresent = async () => {
    if (submitAttMutation.isPending || students.length === 0) {
      onOpenAttendance();
      return;
    }
    const statusMap: Record<string, WslhAttendanceStatus> = {};
    for (const st of students) {
      const sid = st._id || st.id || '';
      if (sid) statusMap[sid] = 'present';
    }
    try {
      await submitAttMutation.mutateAsync({
        date: todayIso,
        slot: 'am',
        statusMap,
      });
      triggerFlash();
      triggerSuccessHaptic();
      showToast('上午全员出勤已一键同步至小程序', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '一键点名失败', 'error');
    }
  };

  const handleQuickDutyQualified = async () => {
    if (markDutyMutation.isPending) return;
    try {
      await markDutyMutation.mutateAsync({
        date: todayIso,
        groupId: dutyQuery.data?.todayGroup?.id || dutyQuery.data?.todayDuty?.groupId,
        result: 'qualified',
      });
      triggerFlash();
      triggerSuccessHaptic();
      showToast('今日值日已一键验收合格', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '值日验收失败', 'error');
    }
  };

  const handleCopyMissingHomework = async () => {
    if (!latestHomework) {
      onOpenHomework();
      return;
    }
    const text = formatHomeworkMissingGroupNotice({
      className: wslh.activeClassName,
      title: latestHomework.title,
      subject: latestHomework.subject,
      date: latestHomework.date,
      missingNames: latestMissingNames,
    });
    const ok = await copyTextToClipboard(text);
    if (ok) {
      triggerSuccessHaptic();
      showToast('作业提醒已复制，可直接粘贴微信群', 'success');
    }
  };

  const completedSteps =
    mode === 'morning'
      ? (amSubmitted ? 1 : 0) +
        (latestHomework && latestMissingNames.length === 0 ? 1 : 0) +
        (activeRisksCount === 0 && openFollowups === 0 ? 1 : 0)
      : (dutyDone || !dutyConfigured ? 1 : 0) +
        (pendingNoticeAndColl === 0 ? 1 : 0) +
        (activeRisksCount === 0 && openFollowups === 0 ? 1 : 0);

  return (
    <Card variant="tinted" padding="md" style={{ position: 'relative' }}>
      <TransferGlowOverlay active={glow} />
      <View style={{ gap: spacing.sm }}>
        {/* Header with Mode Switcher */}
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <SymbolIcon
              name={mode === 'morning' ? 'sunrise.fill' : 'sunset.fill'}
              size={15}
              color={colors.accent}
            />
            <Text style={[typography.headline, { color: colors.text }]}>
              {mode === 'morning' ? '早读 30 秒快刷' : '放学 60 秒收口'}
            </Text>
          </View>
          <View style={styles.modePills}>
            {(['morning', 'dismissal'] as const).map((m) => {
              const active = mode === m;
              return (
                <Pressable
                  key={m}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setMode(m);
                  }}
                  style={[
                    styles.modeChip,
                    {
                      borderRadius: radii.pill,
                      backgroundColor: active ? colors.text : colors.surface,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      {
                        color: active ? colors.canvas : colors.textMuted,
                        fontWeight: '600',
                      },
                    ]}>
                    {m === 'morning' ? '早读' : '放学'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.progressRow}>
          <Pill
            label={completedSteps === 3 ? '本时段已全部收口' : `进度 ${completedSteps} / 3`}
            tone={completedSteps === 3 ? 'neutral' : 'accent'}
            dot={completedSteps < 3}
          />
          <Text style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
            {mode === 'morning'
              ? '免切抽屉，原地搞定考勤、作业与今日重点'
              : '离校前核对值日、通知与明日课前准备'}
          </Text>
        </View>

        {mode === 'morning' ? (
          <View style={{ gap: spacing.xs }}>
            {/* Step 1: Morning Attendance */}
            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon
                name={amSubmitted ? 'checkmark.circle.fill' : 'circle'}
                size={16}
                color={amSubmitted ? colors.accent : colors.textDim}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  1. 上午考勤点名
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {amSubmitted ? '今日上午考勤已同步小程序' : `共 ${students.length} 人待打卡`}
                </Text>
              </View>
              {amSubmitted ? (
                <Button title="核对" size="sm" variant="secondary" onPress={onOpenAttendance} />
              ) : (
                <View style={styles.btnPair}>
                  <Button
                    title="全员到齐"
                    size="sm"
                    variant="accent"
                    loading={submitAttMutation.isPending}
                    onPress={() => void handleQuickAllPresent()}
                  />
                  <Button title="标异常" size="sm" variant="secondary" onPress={onOpenAttendance} />
                </View>
              )}
            </View>

            {/* Step 2: Latest Homework */}
            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon
                name={
                  latestHomework && latestMissingNames.length === 0
                    ? 'checkmark.circle.fill'
                    : 'book.closed'
                }
                size={16}
                color={
                  latestMissingNames.length > 0 ? colors.accent : colors.textDim
                }
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text numberOfLines={1} style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  2. 作业收交{latestHomework ? ` · ${latestHomework.title}` : ''}
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {!latestHomework
                    ? '暂无近期登记记录'
                    : latestMissingNames.length > 0
                      ? `${latestMissingNames.length} 人未交：${latestMissingNames.slice(0, 3).join('、')}`
                      : '最新一次作业已全员收齐'}
                </Text>
              </View>
              {latestHomework && latestMissingNames.length > 0 ? (
                <Button
                  title="复制未交"
                  size="sm"
                  variant="secondary"
                  onPress={() => void handleCopyMissingHomework()}
                />
              ) : (
                <Button title="登记" size="sm" variant="secondary" onPress={onOpenHomework} />
              )}
            </View>

            {/* Step 3: Morning AI Briefing */}
            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon name="sparkles" size={16} color={colors.accent} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  3. 一句话整理今日重点
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {activeRisksCount + openFollowups > 0
                    ? `活跃风险 ${activeRisksCount} · 待跟进 ${openFollowups}`
                    : 'AI 汇总今日课表、班务脉搏与需关注学生'}
                </Text>
              </View>
              <Button
                title="AI 晨报"
                size="sm"
                variant="secondary"
                onPress={() => {
                  triggerLightHaptic();
                  onOpenAiPrompt(
                    '请结合今日考勤、近期作业缺交、活跃风险台账、班务脉搏和我的今日课表，给我一份 1 分钟能看完的「早读重点关注清单」。',
                  );
                }}
              />
            </View>
          </View>
        ) : (
          <View style={{ gap: spacing.xs }}>
            {/* Step 1: Duty Verification */}
            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon
                name={dutyDone ? 'checkmark.circle.fill' : 'checklist'}
                size={16}
                color={dutyDone ? colors.accent : colors.textDim}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  1. 今日值日验收
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {dutyDone
                    ? '今日值日已验收合格'
                    : dutyQuery.data?.todayGroup?.name
                      ? `今日值日：${dutyQuery.data.todayGroup.name}`
                      : '点击核对今日值日生并完成验收'}
                </Text>
              </View>
              {dutyDone ? (
                <Button title="查看" size="sm" variant="secondary" onPress={onOpenDuty} />
              ) : (
                <View style={styles.btnPair}>
                  <Button
                    title="一键合格"
                    size="sm"
                    variant="accent"
                    loading={markDutyMutation.isPending}
                    onPress={() => void handleQuickDutyQualified()}
                  />
                  <Button title="详情" size="sm" variant="secondary" onPress={onOpenDuty} />
                </View>
              )}
            </View>

            {/* Step 2: Notices & Risks */}
            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon
                name={pendingNoticeAndColl === 0 && openFollowups === 0 ? 'checkmark.circle.fill' : 'megaphone'}
                size={16}
                color={pendingNoticeAndColl + openFollowups > 0 ? colors.accent : colors.textDim}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  2. 通知收集与待跟进收口
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {pendingNoticeAndColl + openFollowups > 0
                    ? `未确认/未交 ${pendingNoticeAndColl} · 待跟进 ${openFollowups}`
                    : '今日通知收集与跟进均无积压'}
                </Text>
              </View>
              <Button title="去处理" size="sm" variant="secondary" onPress={onOpenWorkspaceHomeroom} />
            </View>

            {/* Step 3: Tomorrow Lesson Prep */}
            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon name="sparkles" size={16} color={colors.accent} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  3. 明日课前准备 & 班务批量记
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  一句话批量记积分/表扬/留痕，或备好明日首节课
                </Text>
              </View>
              <Button
                title="AI 收口"
                size="sm"
                variant="secondary"
                onPress={() => {
                  triggerLightHaptic();
                  onOpenAiPrompt(
                    '请结合今日考勤、值日、作业、体考与学生积分情况，帮我做一份放学前 1 分钟班情复盘，并顺便给明天第一节课准备好简明教案与 3 道随堂测（含答案）。',
                  );
                }}
              />
            </View>
          </View>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modePills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  modeChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  btnPair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
