import { type Href, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  useWslhCreateBehaviorMutation,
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
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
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

// === Native Module #3: Duty Roster & Visual Calendar (值日轮值周历 · M40 Upgrade) ===

function formatChineseWeekday(isoDate: string, fallback?: string): string {
  if (fallback && fallback.trim()) return fallback.trim();
  const d = new Date(`${isoDate}T12:00:00+08:00`);
  if (Number.isNaN(d.getTime())) return '';
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()] ?? '';
}

export function WslhDutySheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassName } = useWslhSession();
  const router = useRouter();

  const [tab, setTab] = useState<'today' | 'schedule'>('today');
  const [note, setNote] = useState('');
  const [glow, setGlow] = useState(false);
  const [absentNames, setAbsentNames] = useState<Record<string, boolean>>({});
  const [adHocSelectedIds, setAdHocSelectedIds] = useState<string[]>([]);
  const [rewardedToday, setRewardedToday] = useState(false);

  const todayIso = getTodayIso();
  const todayQuery = useWslhDutyTodayQuery(visible);
  const scheduleQuery = useWslhDutyScheduleQuery(visible && tab === 'schedule');
  const studentsQuery = useWslhStudentsQuery(visible);
  const markMutation = useWslhMarkDutyCompleteMutation();
  const createBehaviorMutation = useWslhCreateBehaviorMutation();

  const todayData = todayQuery.data;
  const students = useMemo(
    () => (Array.isArray(studentsQuery.data) ? studentsQuery.data : []),
    [studentsQuery.data],
  );

  const studentIdByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of students) {
      const sid = s._id || s.id;
      if (sid && s.name) map.set(s.name.trim(), sid);
    }
    return map;
  }, [students]);

  const todayMembers = useMemo<{ name: string; studentId?: string; task?: string }[]>(() => {
    const out: { name: string; studentId?: string; task?: string }[] = [];
    const seen = new Set<string>();
    const pushMember = (
      m: WslhDutyMember | { name?: string; studentName?: string; studentId?: string; _id?: string; task?: string },
    ) => {
      const name = String((m as { studentName?: string }).studentName || m.name || '').trim();
      if (!name || seen.has(name)) return;
      seen.add(name);
      const sid = m.studentId || (m as { _id?: string })._id || studentIdByName.get(name);
      out.push({ name, studentId: sid, task: m.task || (m as { role?: string }).role });
    };
    (todayData?.todayDuty?.assignments ?? []).forEach(pushMember);
    (todayData?.todayDuty?.members ?? []).forEach(pushMember);
    (todayData?.todayDuty?.students ?? []).forEach(pushMember);
    (todayData?.todayGroup?.members ?? []).forEach(pushMember);
    return out;
  }, [studentIdByName, todayData]);

  const presentMembers = useMemo(
    () => todayMembers.filter((m) => !absentNames[m.name]),
    [absentNames, todayMembers],
  );

  const presentStudentIds = useMemo(
    () => presentMembers.map((m) => m.studentId).filter((id): id is string => Boolean(id)),
    [presentMembers],
  );

  const toggleMemberPresent = (name: string) => {
    triggerSelectionHaptic();
    setAbsentNames((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const handleRewardPoints = async (targetIds: string[], labelPrefix = '值日') => {
    if (targetIds.length === 0 || createBehaviorMutation.isPending) {
      showToast('请先选择至少 1 位到岗值日生', 'warning');
      return;
    }
    try {
      await createBehaviorMutation.mutateAsync({
        studentIds: targetIds,
        behaviorKey: 'duty_excellent',
        behaviorLabel: '值日认真负责',
        points: 1,
        fact: `${todayData?.date || todayIso} ${labelPrefix}表现优秀`,
        occurredAt: todayData?.date || todayIso,
      });
      setRewardedToday(true);
      setGlow(true);
      setTimeout(() => setGlow(false), 750);
      triggerSuccessHaptic();
      showToast(`已为 ${targetIds.length} 位到岗值日生各 +1 行为分`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '值日加分失败', 'error');
    }
  };

  const handleMark = async (result: 'qualified' | 'rework') => {
    try {
      const absentList = todayMembers.filter((m) => absentNames[m.name]).map((m) => m.name);
      const composedNote = [
        note.trim(),
        absentList.length > 0 ? `未到岗：${absentList.join('、')}` : '',
      ]
        .filter(Boolean)
        .join('；');
      await markMutation.mutateAsync({
        date: todayData?.date || todayIso,
        groupId: todayData?.todayGroup?.id || todayData?.todayDuty?.groupId,
        result,
        note: composedNote || undefined,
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

  const scheduleWeeks = useMemo(() => {
    const items = (scheduleQuery.data?.schedule ?? []).slice(0, 14);
    const week1 = items.slice(0, 7);
    const week2 = items.slice(7, 14);
    return [
      ...(week1.length > 0 ? [{ label: '近 7 日排班', items: week1 }] : []),
      ...(week2.length > 0 ? [{ label: '下周排班', items: week2 }] : []),
    ];
  }, [scheduleQuery.data?.schedule]);

  const adHocStudents = useMemo(
    () => students.filter((s) => adHocSelectedIds.includes(s._id || s.id || '')),
    [adHocSelectedIds, students],
  );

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
            { value: 'schedule', label: '两周周历' },
          ]}
        />

        {tab === 'today' ? (
          todayQuery.isLoading ? (
            <SkeletonCard lines={4} />
          ) : !todayData?.configured ? (
            <View style={{ gap: spacing.md }}>
              <Card variant="tinted" padding="sm">
                <View style={{ gap: 6 }}>
                  <View style={styles.rowBetween}>
                    <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                      临时值日速排（无需先配排班表）
                    </Text>
                    <Pill label="快捷兜底" tone="accent" />
                  </View>
                  <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                    本班暂未在小程序配置固定排班。你现在就可以直接点选今日值日生发群或一键 +1 行为分，或让小派自动生成两周均衡轮值表。
                  </Text>
                </View>
              </Card>

              {students.length > 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <SectionHeader
                    title={`点选今日值日生（已选 ${adHocSelectedIds.length} 人）`}
                    actionLabel={adHocSelectedIds.length > 0 ? '清空' : undefined}
                    onAction={
                      adHocSelectedIds.length > 0 ? () => setAdHocSelectedIds([]) : undefined
                    }
                  />
                  <View style={styles.pillWrap}>
                    {students.slice(0, 48).map((s) => {
                      const sid = s._id || s.id || '';
                      const selected = adHocSelectedIds.includes(sid);
                      return (
                        <Pressable
                          key={sid}
                          accessibilityRole="button"
                          onPress={() => {
                            triggerSelectionHaptic();
                            setAdHocSelectedIds((prev) =>
                              prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid],
                            );
                          }}
                          style={[
                            styles.dutyCheckChip,
                            {
                              backgroundColor: selected ? colors.accent : colors.surfaceSoft,
                              borderColor: selected ? colors.accent : colors.border,
                              borderRadius: radii.pill,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption1,
                              { color: selected ? '#FFFFFF' : colors.text, fontWeight: '600' },
                            ]}>
                            {s.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              <View style={{ gap: spacing.xs }}>
                {adHocSelectedIds.length > 0 ? (
                  <>
                    <Button
                      title={
                        createBehaviorMutation.isPending
                          ? '加分同步中…'
                          : `给已选 ${adHocSelectedIds.length} 位值日生各 +1 行为分`
                      }
                      icon="star.circle.fill"
                      variant="accent"
                      loading={createBehaviorMutation.isPending}
                      onPress={() => void handleRewardPoints(adHocSelectedIds, '临时值日')}
                      fullWidth
                    />
                    <Button
                      title="复制今日值日名单发群"
                      icon="doc.on.doc"
                      variant="secondary"
                      onPress={() => {
                        const text = formatDutyTodayGroupNotice({
                          className: activeClassName,
                          date: todayIso,
                          groupName: '今日值日',
                          members: adHocStudents.map((s) => s.name),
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
                  </>
                ) : null}
                <Button
                  title="让 AI 生成两周均衡值日排班表"
                  icon="sparkles"
                  variant={adHocSelectedIds.length > 0 ? 'secondary' : 'accent'}
                  onPress={() => {
                    onClose();
                    router.push({
                      pathname: '/chat',
                      params: {
                        prompt: `请根据「${activeClassName || '本班'}」现有学生名单，帮我排一份两周（周一至周五）均衡的值日轮值表（含组长、扫地、擦黑板、倒垃圾分工），并做成可直接打印张贴的 Word 文档。`,
                      },
                    } as unknown as Href);
                  }}
                  fullWidth
                />
              </View>
            </View>
          ) : (
            <View style={{ gap: spacing.md }}>
              <Card style={{ position: 'relative', overflow: 'hidden' }}>
                <TransferGlowOverlay active={glow} />
                <View style={{ gap: spacing.sm }}>
                  <View style={styles.rowBetween}>
                    <View style={{ gap: 2, flex: 1 }}>
                      <Text style={[typography.title3, { color: colors.text }]}>
                        {todayData.todayGroup?.name ||
                          todayData.todayDuty?.groupName ||
                          '今日值日组'}
                      </Text>
                      <Text style={[typography.caption1, { color: colors.textDim }]}>
                        {todayData.date || todayIso} · {formatChineseWeekday(todayData.date || todayIso)}
                        {todayData.todayGroup?.leaderName
                          ? ` · 组长：${todayData.todayGroup.leaderName}`
                          : ''}
                      </Text>
                    </View>
                    <Pill
                      label={
                        todayData.todayLog?.result === 'qualified'
                          ? '已验收合格'
                          : todayData.todayLog?.result === 'rework'
                            ? '需返工'
                            : '待验收'
                      }
                      tone={todayData.todayLog?.result === 'qualified' ? 'neutral' : 'accent'}
                      pulseDot={!todayData.todayLog}
                    />
                  </View>

                  {todayMembers.length > 0 ? (
                    <View style={{ gap: 6 }}>
                      <Text style={[typography.caption2, { color: colors.textDim }]}>
                        轻点学生切换「到岗 / 缺岗」（当前到岗 {presentMembers.length}/{todayMembers.length} 人）：
                      </Text>
                      <View style={styles.pillWrap}>
                        {todayMembers.map((m) => {
                          const isAbsent = Boolean(absentNames[m.name]);
                          return (
                            <Pressable
                              key={m.name}
                              accessibilityRole="button"
                              onPress={() => toggleMemberPresent(m.name)}
                              style={({ pressed }) => [
                                styles.dutyCheckChip,
                                {
                                  backgroundColor: isAbsent
                                    ? colors.surfaceSoft
                                    : isDark
                                      ? colors.accentSoft
                                      : colors.surfaceSoft,
                                  borderColor: isAbsent ? colors.separator : colors.accentBorder,
                                  borderRadius: radii.pill,
                                  opacity: pressed ? 0.75 : isAbsent ? 0.55 : 1,
                                },
                              ]}>
                              <SymbolIcon
                                name={isAbsent ? 'xmark.circle' : 'checkmark.circle.fill'}
                                size={13}
                                color={isAbsent ? colors.textDim : colors.accent}
                              />
                              <Text
                                style={[
                                  typography.caption1,
                                  {
                                    color: isAbsent ? colors.textDim : colors.text,
                                    fontWeight: isAbsent ? '400' : '600',
                                    textDecorationLine: isAbsent ? 'line-through' : 'none',
                                  },
                                ]}>
                                {m.task ? `${m.name} · ${m.task}` : m.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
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
                {presentStudentIds.length > 0 ? (
                  <Button
                    title={
                      rewardedToday
                        ? `已为到岗 ${presentStudentIds.length} 人加分 ✓`
                        : createBehaviorMutation.isPending
                          ? '正在写入行为积分…'
                          : `给到岗 ${presentStudentIds.length} 位值日生各 +1 行为分`
                    }
                    icon="star.circle"
                    variant="secondary"
                    disabled={createBehaviorMutation.isPending}
                    onPress={() => void handleRewardPoints(presentStudentIds)}
                    fullWidth
                  />
                ) : null}
                <View style={{ flexDirection: 'row', gap: spacing.xs }}>
                  <Button
                    title="标记需返工"
                    variant="secondary"
                    disabled={markMutation.isPending}
                    onPress={() => void handleMark('rework')}
                    style={{ flex: 1 }}
                  />
                  <Button
                    title="复制名单发群"
                    icon="doc.on.doc"
                    variant="secondary"
                    onPress={() => {
                      const text = formatDutyTodayGroupNotice({
                        className: activeClassName,
                        date: todayData.date || todayIso,
                        groupName: todayData.todayGroup?.name || todayData.todayDuty?.groupName,
                        leaderName: todayData.todayGroup?.leaderName,
                        members: presentMembers.map((m) => (m.task ? `${m.name}(${m.task})` : m.name)),
                        result: todayData.todayLog?.result,
                      });
                      void copyTextToClipboard(text).then((ok) => {
                        if (ok) {
                          triggerSuccessHaptic();
                          showToast('值日名单已复制，可直接粘贴班级群', 'success');
                        }
                      });
                    }}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            </View>
          )
        ) : scheduleQuery.isLoading ? (
          <SkeletonCard lines={4} />
        ) : scheduleWeeks.length > 0 ? (
          <View style={{ gap: spacing.md }}>
            {scheduleWeeks.map((wk) => (
              <View key={wk.label} style={{ gap: spacing.xs }}>
                <SectionHeader title={wk.label} />
                <View style={{ gap: 8 }}>
                  {wk.items.map((item) => {
                    const isToday = item.date === todayIso;
                    const wkLabel = formatChineseWeekday(item.date, item.weekday);
                    const memberNames = [
                      ...(item.assignments ?? []).map((a) => a.studentName || a.name),
                      ...(item.members ?? []).map((m) => m.name),
                    ].filter((x): x is string => Boolean(x));

                    return (
                      <View
                        key={item.date}
                        style={[
                          styles.dutyDayCard,
                          {
                            backgroundColor: isToday ? colors.surface : colors.surfaceSoft,
                            borderColor: isToday ? colors.accentBorder : colors.separator,
                            borderRadius: radii.md,
                          },
                        ]}>
                        {isToday ? (
                          <View
                            pointerEvents="none"
                            style={[styles.dutyTodayRail, { backgroundColor: colors.accent }]}
                          />
                        ) : null}
                        <View style={styles.rowBetween}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text
                              style={[
                                typography.subheadline,
                                {
                                  color: isToday ? colors.accent : colors.text,
                                  fontWeight: '700',
                                  fontVariant: ['tabular-nums'],
                                },
                              ]}>
                              {item.date.slice(5)}
                            </Text>
                            <Text style={[typography.caption1, { color: colors.textMuted }]}>
                              {wkLabel}
                              {item.groupName ? ` · ${item.groupName}` : ''}
                            </Text>
                          </View>
                          {item.completed ? (
                            <Pill
                              label={item.result === 'rework' ? '需返工' : '已验收'}
                              tone={item.result === 'rework' ? 'accent' : 'success'}
                            />
                          ) : isToday ? (
                            <Pill label="今日值日" tone="accent" pulseDot />
                          ) : (
                            <Pill label="待值日" tone="neutral" />
                          )}
                        </View>

                        {memberNames.length > 0 ? (
                          <View style={styles.pillWrap}>
                            {memberNames.slice(0, 8).map((nm, idx) => (
                              <View
                                key={`${item.date}-${nm}-${idx}`}
                                style={[
                                  styles.dutyMiniTag,
                                  {
                                    backgroundColor: isToday ? colors.surfaceSoft : colors.surface,
                                    borderColor: colors.separator,
                                  },
                                ]}>
                                <Text style={[typography.caption2, { color: colors.text }]}>
                                  {nm}
                                </Text>
                              </View>
                            ))}
                          </View>
                        ) : (
                          <Text style={[typography.caption1, { color: colors.textDim }]}>
                            轮空 / 休息日
                          </Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </View>
        ) : (
          <EmptyState
            icon="calendar"
            title="暂无值日周历排班"
            message="可切回「今日值日」直接点选临时值日生，或让小派自动排出两周轮值表。"
          />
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

const PE_COLORS: Record<WslhPeStatus, { color: string; bgLight: string; bgDark: string }> = {
  present: { color: '#16A34A', bgLight: 'rgba(22, 163, 74, 0.08)', bgDark: 'rgba(34, 197, 94, 0.14)' },
  menstrual: { color: '#D97706', bgLight: 'rgba(217, 119, 6, 0.12)', bgDark: 'rgba(245, 158, 11, 0.18)' },
  leave: { color: '#2563EB', bgLight: 'rgba(37, 99, 235, 0.12)', bgDark: 'rgba(96, 165, 250, 0.18)' },
  absent: { color: '#DC2626', bgLight: 'rgba(220, 38, 38, 0.12)', bgDark: 'rgba(248, 113, 113, 0.2)' },
};

export function WslhPeAttendanceSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassName } = useWslhSession();

  const [tab, setTab] = useState<'mark' | 'stat'>('mark');
  const [date] = useState(() => getTodayIso());
  const [search, setSearch] = useState('');
  const [overrides, setOverrides] = useState<Record<string, WslhPeStatus>>({});
  const [saveState, setSaveState] = useState<'idle' | 'pending' | 'saving' | 'saved' | 'error'>('idle');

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

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const pendingMapRef = useRef<{ map: Record<string, WslhPeStatus>; toastText?: string } | null>(null);

  const flushPeSave = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      while (pendingMapRef.current) {
        const pending = pendingMapRef.current;
        pendingMapRef.current = null;
        if (Object.keys(pending.map).length === 0) continue;
        setSaveState('saving');
        try {
          const res = await submitMutation.mutateAsync({
            date,
            sessionLabel: '体育课',
            statusMap: pending.map,
          });
          if (pending.toastText) {
            triggerSuccessHaptic();
            const warnCount = res.warnings?.length ?? 0;
            showToast(
              warnCount > 0 ? `${pending.toastText}（${warnCount} 人达标率预警）` : pending.toastText,
              'success',
            );
          }
          setSaveState(pendingMapRef.current ? 'pending' : 'saved');
        } catch (err) {
          setSaveState('error');
          triggerErrorHaptic();
          showToast(err instanceof Error ? err.message : '自动同步体育考勤失败', 'error');
        }
      }
    } finally {
      inFlightRef.current = false;
    }
  };

  const schedulePeSave = (
    nextMap: Record<string, WslhPeStatus>,
    options: { immediate?: boolean; toastText?: string } = {},
  ) => {
    if (Object.keys(nextMap).length === 0) return;
    pendingMapRef.current = { map: nextMap, toastText: options.toastText };
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (options.immediate) {
      void flushPeSave();
      return;
    }
    setSaveState('pending');
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flushPeSave();
    }, 400);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const handleClosePe = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (pendingMapRef.current) {
      void flushPeSave();
    }
    onClose();
  };

  const handleCycle = (sid: string) => {
    triggerSelectionHaptic();
    const cur = effectiveMap[sid] ?? 'present';
    const next = PE_CYCLE[(PE_CYCLE.indexOf(cur) + 1) % PE_CYCLE.length];
    const nextMap = { ...effectiveMap, [sid]: next };
    setOverrides((prev) => ({ ...prev, [sid]: next }));
    schedulePeSave(nextMap);
  };

  const handleAllPresentPe = () => {
    if (students.length === 0) return;
    triggerLightHaptic();
    const next: Record<string, WslhPeStatus> = {};
    students.forEach((s) => {
      const sid = s._id || s.id || '';
      if (sid) next[sid] = 'present';
    });
    setOverrides(next);
    schedulePeSave(next, { immediate: true, toastText: '体育课全员出勤已同步小程序' });
  };

  const stat = peStatQuery.data;

  return (
    <Sheet
      visible={visible}
      title={`体育考勤${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={handleClosePe}
      trailingLabel={tab === 'mark' ? '全员出勤' : undefined}
      trailingDisabled={students.length === 0 || saveState === 'saving'}
      onTrailingPress={tab === 'mark' ? handleAllPresentPe : undefined}>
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
            <View style={styles.rowBetween}>
              <Text style={[typography.caption2, { color: colors.textDim }]}>
                点学生卡轮换：出勤 → 见习 → 请假 → 缺勤（0.4s 自动保存）
              </Text>
              <Pill
                label={
                  saveState === 'saving'
                    ? '同步中…'
                    : saveState === 'pending'
                      ? '即将保存…'
                      : saveState === 'error'
                        ? '同步失败'
                        : saveState === 'saved'
                          ? '已同步 ✓'
                          : '自动保存'
                }
                tone={saveState === 'error' ? 'accent' : 'neutral'}
                dot={saveState === 'saving' || saveState === 'pending'}
              />
            </View>

            <View
              style={[
                styles.metricRow,
                { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
              ]}>
              <View style={styles.metricCell}>
                <RollingNumber
                  value={counts.present}
                  lineHeight={24}
                  style={{ ...typography.title3, color: PE_COLORS.present.color, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>出勤</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <RollingNumber
                  value={counts.menstrual}
                  lineHeight={24}
                  style={{ ...typography.title3, color: counts.menstrual > 0 ? PE_COLORS.menstrual.color : colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>见习</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <RollingNumber
                  value={counts.leave}
                  lineHeight={24}
                  style={{ ...typography.title3, color: counts.leave > 0 ? PE_COLORS.leave.color : colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>请假</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <RollingNumber
                  value={counts.absent}
                  lineHeight={24}
                  style={{ ...typography.title3, color: counts.absent > 0 ? PE_COLORS.absent.color : colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>缺勤</Text>
              </View>
            </View>

            <SearchField value={search} onChangeText={setSearch} placeholder="按姓名筛选学生" />

            {studentsQuery.isLoading ? (
              <SkeletonCard lines={3} />
            ) : filtered.length > 0 ? (
              <View style={styles.peGrid}>
                {filtered.map((st) => {
                  const sid = st._id || st.id || '';
                  const status = effectiveMap[sid] ?? 'present';
                  const meta = PE_META[status];
                  const pal = PE_COLORS[status];
                  const abnormal = status !== 'present';
                  return (
                    <Pressable
                      key={sid}
                      accessibilityRole="button"
                      onPress={() => handleCycle(sid)}
                      style={[
                        styles.peGridCard,
                        {
                          borderRadius: radii.md,
                          backgroundColor: abnormal
                            ? isDark
                              ? pal.bgDark
                              : pal.bgLight
                            : colors.surfaceSoft,
                          borderColor: abnormal ? pal.color : colors.separator,
                          borderWidth: abnormal ? 1.5 : StyleSheet.hairlineWidth,
                        },
                      ]}>
                      {st.no ? (
                        <Text style={[typography.caption2, { color: colors.textDim, fontSize: 10 }]}>
                          #{st.no}
                        </Text>
                      ) : null}
                      <Text
                        numberOfLines={1}
                        style={[typography.footnote, { color: colors.text, fontWeight: abnormal ? '700' : '600' }]}>
                        {st.name}
                      </Text>
                      <Text
                        style={[typography.caption2, { color: pal.color, fontWeight: '700', marginTop: 2 }]}>
                        {meta.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <EmptyState icon="figure.run" title="暂无学生名单" />
            )}

            <TactilePushButton
              title={saveState === 'saving' ? '正在同步…' : '立即同步体育考勤'}
              icon="checkmark"
              loading={saveState === 'saving'}
              disabled={students.length === 0}
              onPress={() =>
                schedulePeSave(effectiveMap, { immediate: true, toastText: '体育考勤已同步至小程序' })
              }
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
  peGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  peGridCard: {
    width: '23.2%',
    minHeight: 72,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dutyCheckChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
  },
  dutyDayCard: {
    position: 'relative',
    paddingLeft: 14,
    paddingRight: 12,
    paddingVertical: 11,
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    overflow: 'hidden',
  },
  dutyTodayRail: {
    position: 'absolute',
    left: 0,
    top: 10,
    bottom: 10,
    width: 3,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
  },
  dutyMiniTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
