import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import {
  useWslhDutyScheduleQuery,
  useWslhDutyTodayQuery,
  useWslhMarkDutyCompleteMutation,
  useWslhPeListQuery,
  useWslhPeSemesterStatQuery,
  useWslhStudentsQuery,
  useWslhSubmitPeMutation,
} from '@/api/wslh/queries';
import type { WslhDutyMember, WslhPeStatus } from '@/api/wslh/types';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  Pill,
  RollingNumber,
  Row,
  SearchField,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  TactilePushButton,
  TransferGlowOverlay,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard, formatDutyTodayGroupNotice } from '@/utils/copyTemplates';
import { getTodayIso } from '@/utils/date';

// === Native Module #3: Duty Roster (值日轮值表) ===

export function WslhDutySheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassName } = useWslhSession();

  const [tab, setTab] = useState<'today' | 'schedule'>('today');
  const [note, setNote] = useState('');
  const [glow, setGlow] = useState(false);

  const todayQuery = useWslhDutyTodayQuery(visible);
  const scheduleQuery = useWslhDutyScheduleQuery(visible && tab === 'schedule');
  const markMutation = useWslhMarkDutyCompleteMutation();

  const todayData = todayQuery.data;

  const todayMembers = useMemo<{ name: string; task?: string }[]>(() => {
    const out: { name: string; task?: string }[] = [];
    const seen = new Set<string>();
    const pushMember = (m: WslhDutyMember | { name?: string; studentName?: string; task?: string }) => {
      const name = String((m as { studentName?: string }).studentName || m.name || '').trim();
      if (!name || seen.has(name)) return;
      seen.add(name);
      out.push({ name, task: m.task || (m as { role?: string }).role });
    };
    (todayData?.todayDuty?.assignments ?? []).forEach(pushMember);
    (todayData?.todayDuty?.members ?? []).forEach(pushMember);
    (todayData?.todayDuty?.students ?? []).forEach(pushMember);
    (todayData?.todayGroup?.members ?? []).forEach(pushMember);
    return out;
  }, [todayData]);

  const handleMark = async (result: 'qualified' | 'rework') => {
    try {
      await markMutation.mutateAsync({
        date: todayData?.date || getTodayIso(),
        groupId: todayData?.todayGroup?.id || todayData?.todayDuty?.groupId,
        result,
        note: note.trim() || undefined,
      });
      setNote('');
      setGlow(true);
      setTimeout(() => setGlow(false), 800);
      triggerSuccessHaptic();
      showToast(
        result === 'qualified' ? '今日值日已验收合格并同步小程序' : '已标记值日需返工',
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '值日验收失败', 'error');
    }
  };

  return (
    <Sheet
      visible={visible}
      title={`值日轮值${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={onClose}>
      <View style={{ gap: spacing.md }}>
        <SegmentedControl<'today' | 'schedule'>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'today', label: '今日值日' },
            { value: 'schedule', label: '两周排班' },
          ]}
        />

        {tab === 'today' ? (
          todayQuery.isLoading ? (
            <SkeletonCard lines={4} />
          ) : !todayData?.configured ? (
            <EmptyState
              icon="checklist"
              title="本班暂未配置值日排班"
              message="在万事留痕小程序完成一次值日分组后，即可在 EduPi 一键查看每日值日生并打卡验收。"
            />
          ) : (
            <View style={{ gap: spacing.md }}>
              <Card style={{ position: 'relative', overflow: 'hidden' }}>
                <TransferGlowOverlay active={glow} />
                <View style={{ gap: spacing.sm }}>
                  <View style={styles.rowBetween}>
                    <Text style={[typography.title3, { color: colors.text }]}>
                      {todayData.todayGroup?.name ||
                        todayData.todayDuty?.groupName ||
                        '今日值日组'}
                    </Text>
                    <Pill
                      label={
                        todayData.todayLog?.result === 'qualified'
                          ? '已验收合格'
                          : todayData.todayLog?.result === 'rework'
                            ? '需返工'
                            : '待验收'
                      }
                      tone={todayData.todayLog?.result === 'qualified' ? 'neutral' : 'accent'}
                      dot={!todayData.todayLog}
                    />
                  </View>

                  {todayData.todayGroup?.leaderName ? (
                    <Text style={[typography.footnote, { color: colors.textMuted }]}>
                      值日组长：{todayData.todayGroup.leaderName}
                    </Text>
                  ) : null}

                  {todayMembers.length > 0 ? (
                    <View style={styles.pillWrap}>
                      {todayMembers.map((m) => (
                        <Pill
                          key={m.name}
                          label={m.task ? `${m.name} · ${m.task}` : m.name}
                          tone="neutral"
                        />
                      ))}
                    </View>
                  ) : (
                    <Text style={[typography.footnote, { color: colors.textDim }]}>
                      今日暂无排班值日生（休息日或轮空）
                    </Text>
                  )}

                  {todayData.todayLog?.note ? (
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>
                      验收备注：{todayData.todayLog.note}
                    </Text>
                  ) : null}
                </View>
              </Card>

              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="验收备注（可选，例如：黑板和走廊整理很干净）"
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

              <View style={{ gap: spacing.sm }}>
                <TactilePushButton
                  title={markMutation.isPending ? '正在同步…' : '验收合格'}
                  icon="checkmark.seal.fill"
                  loading={markMutation.isPending}
                  onPress={() => void handleMark('qualified')}
                />
                <Button
                  title="标记需返工"
                  variant="secondary"
                  disabled={markMutation.isPending}
                  onPress={() => void handleMark('rework')}
                  fullWidth
                />
                <Button
                  title="复制今日值日名单发群"
                  icon="doc.on.doc"
                  variant="secondary"
                  onPress={() => {
                    const text = formatDutyTodayGroupNotice({
                      className: activeClassName,
                      date: todayData.date || getTodayIso(),
                      groupName: todayData.todayGroup?.name || todayData.todayDuty?.groupName,
                      leaderName: todayData.todayGroup?.leaderName,
                      members: todayMembers.map((m) => (m.task ? `${m.name}(${m.task})` : m.name)),
                      result: todayData.todayLog?.result,
                    });
                    void copyTextToClipboard(text).then((ok) => {
                      if (ok) {
                        triggerSuccessHaptic();
                        showToast('值日名单已复制，可直接粘贴班级群', 'success');
                      }
                    });
                  }}
                  fullWidth
                />
              </View>
            </View>
          )
        ) : scheduleQuery.isLoading ? (
          <SkeletonCard lines={4} />
        ) : (scheduleQuery.data?.schedule ?? []).length > 0 ? (
          <GroupedList variant="flat">
            {(scheduleQuery.data?.schedule ?? []).slice(0, 14).map((item) => {
              const names = [
                ...(item.assignments ?? []).map((a) => a.studentName || a.name),
                ...(item.members ?? []).map((m) => m.name),
              ]
                .filter(Boolean)
                .slice(0, 6)
                .join('、');
              return (
                <Row
                  key={item.date}
                  title={`${item.date}${item.groupName ? ` · ${item.groupName}` : ''}`}
                  subtitle={names || '轮空 / 休息'}
                  trailing={
                    item.completed ? (
                      <Pill
                        label={item.result === 'rework' ? '返工' : '已验'}
                        tone={item.result === 'rework' ? 'accent' : 'neutral'}
                      />
                    ) : null
                  }
                />
              );
            })}
          </GroupedList>
        ) : (
          <EmptyState icon="calendar" title="暂无值日排班表" />
        )}
      </View>
    </Sheet>
  );
}

// === Native Module #4: PE Attendance (体育考勤) ===

const PE_CYCLE: readonly WslhPeStatus[] = ['present', 'menstrual', 'leave', 'absent'];
const PE_META: Record<WslhPeStatus, { label: string; tone: 'neutral' | 'accent' }> = {
  present: { label: '出勤', tone: 'neutral' },
  menstrual: { label: '见习', tone: 'neutral' },
  leave: { label: '请假', tone: 'accent' },
  absent: { label: '缺勤', tone: 'accent' },
};

export function WslhPeAttendanceSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassName } = useWslhSession();

  const [tab, setTab] = useState<'mark' | 'stat'>('mark');
  const [date] = useState(() => getTodayIso());
  const [search, setSearch] = useState('');
  const [overrides, setOverrides] = useState<Record<string, WslhPeStatus>>({});

  const studentsQuery = useWslhStudentsQuery(visible);
  const peDayQuery = useWslhPeListQuery(date, visible && tab === 'mark');
  const peStatQuery = useWslhPeSemesterStatQuery(visible && tab === 'stat');
  const submitMutation = useWslhSubmitPeMutation();

  const students = useMemo(
    () => (Array.isArray(studentsQuery.data) ? studentsQuery.data : []),
    [studentsQuery.data],
  );

  const serverMap = useMemo(() => {
    const map: Record<string, WslhPeStatus> = {};
    if (Array.isArray(peDayQuery.data)) {
      for (const row of peDayQuery.data) {
        const sid = row.studentId || row._id;
        if (sid && row.status) map[sid] = row.status;
      }
    }
    return map;
  }, [peDayQuery.data]);

  const effectiveMap = useMemo(() => {
    const map: Record<string, WslhPeStatus> = {};
    for (const st of students) {
      const sid = st._id || st.id || '';
      if (sid) map[sid] = overrides[sid] ?? serverMap[sid] ?? 'present';
    }
    return map;
  }, [overrides, serverMap, students]);

  const counts = useMemo(() => {
    let present = 0;
    let menstrual = 0;
    let leave = 0;
    let absent = 0;
    for (const s of Object.values(effectiveMap)) {
      if (s === 'menstrual') menstrual += 1;
      else if (s === 'leave') leave += 1;
      else if (s === 'absent') absent += 1;
      else present += 1;
    }
    return { present, menstrual, leave, absent };
  }, [effectiveMap]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((st) => !q || st.name.toLowerCase().includes(q));
  }, [search, students]);

  const handleCycle = (sid: string) => {
    triggerSelectionHaptic();
    const cur = effectiveMap[sid] ?? 'present';
    const next = PE_CYCLE[(PE_CYCLE.indexOf(cur) + 1) % PE_CYCLE.length];
    setOverrides((prev) => ({ ...prev, [sid]: next }));
  };

  const handleSubmit = async () => {
    if (students.length === 0 || submitMutation.isPending) return;
    try {
      const res = await submitMutation.mutateAsync({
        date,
        sessionLabel: '体育课',
        statusMap: effectiveMap,
      });
      setOverrides({});
      triggerSuccessHaptic();
      const warnCount = res.warnings?.length ?? 0;
      showToast(
        warnCount > 0
          ? `体育考勤已同步（${warnCount} 人达标率预警）`
          : '体育考勤已同步至小程序',
        'success',
      );
      onClose();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '提交体育考勤失败', 'error');
    }
  };

  const stat = peStatQuery.data;

  return (
    <Sheet
      visible={visible}
      title={`体育考勤${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={onClose}
      trailingLabel={tab === 'mark' ? '全员出勤' : undefined}
      onTrailingPress={
        tab === 'mark'
          ? () => {
              triggerLightHaptic();
              const next: Record<string, WslhPeStatus> = {};
              students.forEach((s) => {
                const sid = s._id || s.id || '';
                if (sid) next[sid] = 'present';
              });
              setOverrides(next);
            }
          : undefined
      }>
      <View style={{ gap: spacing.md }}>
        <SegmentedControl<'mark' | 'stat'>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'mark', label: `今日点名 (${date.slice(5)})` },
            { value: 'stat', label: '学期达标统计' },
          ]}
        />

        {tab === 'mark' ? (
          <View style={{ gap: spacing.md }}>
            <View
              style={[
                styles.metricRow,
                { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
              ]}>
              <View style={styles.metricCell}>
                <RollingNumber
                  value={counts.present}
                  lineHeight={24}
                  style={{ ...typography.title3, color: colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>出勤</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <RollingNumber
                  value={counts.menstrual}
                  lineHeight={24}
                  style={{ ...typography.title3, color: colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>见习</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <RollingNumber
                  value={counts.leave}
                  lineHeight={24}
                  style={{ ...typography.title3, color: colors.accent, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>请假</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <RollingNumber
                  value={counts.absent}
                  lineHeight={24}
                  style={{ ...typography.title3, color: colors.accent, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>缺勤</Text>
              </View>
            </View>

            <SearchField value={search} onChangeText={setSearch} placeholder="按姓名筛选学生" />

            {studentsQuery.isLoading ? (
              <SkeletonCard lines={3} />
            ) : filtered.length > 0 ? (
              <GroupedList variant="flat" footer="点击行轮换：出勤 → 见习 → 请假 → 缺勤。">
                {filtered.map((st) => {
                  const sid = st._id || st.id || '';
                  const status = effectiveMap[sid] ?? 'present';
                  const meta = PE_META[status];
                  return (
                    <Row
                      key={sid}
                      title={st.name}
                      subtitle={st.no ? `学号 #${st.no}` : undefined}
                      onPress={() => handleCycle(sid)}
                      trailing={
                        <Pill
                          label={meta.label}
                          tone={meta.tone}
                          dot={status === 'absent' || status === 'leave'}
                        />
                      }
                    />
                  );
                })}
              </GroupedList>
            ) : (
              <EmptyState icon="figure.run" title="暂无学生名单" />
            )}

            <TactilePushButton
              title={submitMutation.isPending ? '正在同步…' : '提交体育考勤'}
              icon="checkmark"
              loading={submitMutation.isPending}
              disabled={students.length === 0}
              onPress={() => void handleSubmit()}
            />
          </View>
        ) : peStatQuery.isLoading ? (
          <SkeletonCard lines={4} />
        ) : (stat?.students ?? []).length > 0 ? (
          <View style={{ gap: spacing.md }}>
            <View
              style={[
                styles.metricRow,
                { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
              ]}>
              <View style={styles.metricCell}>
                <Text style={[typography.title2, { color: colors.text, fontWeight: '700' }]}>
                  {stat?.totalSessions ?? 0}
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>累计课次</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <Text style={[typography.title2, { color: colors.accent, fontWeight: '700' }]}>
                  {Math.round(
                    (stat?.classRate ?? 0) * ((stat?.classRate ?? 0) <= 1 ? 100 : 1),
                  )}
                  %
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>班级出勤率</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <Text style={[typography.title2, { color: colors.text, fontWeight: '700' }]}>
                  {stat?.warningCount ?? 0}
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>预警人数</Text>
              </View>
            </View>

            <GroupedList variant="flat">
              {(stat?.students ?? []).map((row) => {
                const pct = Math.round(row.rate * (row.rate <= 1 ? 100 : 1));
                return (
                  <Row
                    key={row.studentId}
                    title={row.studentName}
                    subtitle={`有效 ${row.validCount}/${row.totalSessions} 次`}
                    trailing={
                      <Pill
                        label={`${pct}%`}
                        tone={row.warning || pct < 80 ? 'accent' : 'neutral'}
                        dot={Boolean(row.warning || pct < 80)}
                      />
                    }
                  />
                );
              })}
            </GroupedList>
          </View>
        ) : (
          <EmptyState icon="figure.run" title="暂无本学期体育考勤统计" />
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 10,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
});
