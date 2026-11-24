import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  useWslhAttendanceQuery,
  useWslhStudentsQuery,
  useWslhSubmitAttendanceMutation,
} from '@/api/wslh/queries';
import type { WslhAttendanceStatus } from '@/api/wslh/types';
import {
  enqueueOfflineHomeroomAction,
  isLikelyNetworkError,
} from '@/state/offlineQueue';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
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
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import {
  buildParentDraftPrompt,
  copyTextToClipboard,
  formatAttendanceGroupNotice,
} from '@/utils/copyTemplates';
import { getTodayIso } from '@/utils/date';

const STATUS_CYCLE: readonly WslhAttendanceStatus[] = ['present', 'late', 'leave', 'absent'];

const STATUS_META: Record<WslhAttendanceStatus, { label: string; tone: 'neutral' | 'accent' }> = {
  present: { label: '出勤', tone: 'neutral' },
  late: { label: '迟到', tone: 'accent' },
  leave: { label: '请假', tone: 'neutral' },
  absent: { label: '缺勤', tone: 'accent' },
};

function offsetIsoDate(daysOffset: number): string {
  const d = new Date(Date.now() + daysOffset * 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

interface WslhAttendanceSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function WslhAttendanceSheet({ visible, onClose }: WslhAttendanceSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const { activeClassId, activeClassName } = useWslhSession();

  const [date, setDate] = useState(() => getTodayIso());
  const [slot, setSlot] = useState<'am' | 'pm'>(() => (new Date().getHours() < 12 ? 'am' : 'pm'));
  const [search, setSearch] = useState('');
  const [overrides, setOverrides] = useState<Record<string, WslhAttendanceStatus>>({});
  const [remarkOverrides, setRemarkOverrides] = useState<Record<string, string>>({});

  const studentsQuery = useWslhStudentsQuery(visible);
  const attendanceQuery = useWslhAttendanceQuery(date, slot, visible);
  const submitMutation = useWslhSubmitAttendanceMutation();

  const students = useMemo(
    () => (Array.isArray(studentsQuery.data) ? studentsQuery.data : []),
    [studentsQuery.data],
  );

  const serverStatusMap = useMemo(() => {
    const map: Record<string, WslhAttendanceStatus> = {};
    const list = Array.isArray(attendanceQuery.data) ? attendanceQuery.data : [];
    for (const row of list) {
      const sid = row.studentId || row._id;
      if (sid && row.status) map[sid] = row.status;
    }
    return map;
  }, [attendanceQuery.data]);

  const serverRemarkMap = useMemo(() => {
    const map: Record<string, string> = {};
    const list = Array.isArray(attendanceQuery.data) ? attendanceQuery.data : [];
    for (const row of list) {
      const sid = row.studentId || row._id;
      if (sid && row.remark) map[sid] = row.remark;
    }
    return map;
  }, [attendanceQuery.data]);

  const hasSubmitted = useMemo(() => {
    const list = Array.isArray(attendanceQuery.data) ? attendanceQuery.data : [];
    return list.some((row) => row.submitted === true);
  }, [attendanceQuery.data]);

  const effectiveStatus = useMemo(() => {
    const map: Record<string, WslhAttendanceStatus> = {};
    for (const st of students) {
      const sid = st._id || st.id || '';
      if (!sid) continue;
      map[sid] = overrides[sid] ?? serverStatusMap[sid] ?? 'present';
    }
    return map;
  }, [overrides, serverStatusMap, students]);

  const effectiveRemarks = useMemo(() => {
    const map: Record<string, string> = { ...serverRemarkMap, ...remarkOverrides };
    return map;
  }, [remarkOverrides, serverRemarkMap]);

  const counts = useMemo(() => {
    let present = 0;
    let late = 0;
    let leave = 0;
    let absent = 0;
    for (const status of Object.values(effectiveStatus)) {
      if (status === 'late') late += 1;
      else if (status === 'leave') leave += 1;
      else if (status === 'absent') absent += 1;
      else present += 1;
    }
    return { present, late, leave, absent, abnormal: late + leave + absent };
  }, [effectiveStatus]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((st) => {
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        String(st.no ?? '').includes(q) ||
        String(st.seatNo ?? '').includes(q)
      );
    });
  }, [search, students]);

  const handleCycleStatus = (sid: string) => {
    triggerSelectionHaptic();
    const cur = effectiveStatus[sid] ?? 'present';
    const next = STATUS_CYCLE[(STATUS_CYCLE.indexOf(cur) + 1) % STATUS_CYCLE.length];
    setOverrides((prev) => ({ ...prev, [sid]: next }));
  };

  const handleSetAllPresent = () => {
    triggerLightHaptic();
    const all: Record<string, WslhAttendanceStatus> = {};
    for (const st of students) {
      const sid = st._id || st.id || '';
      if (sid) all[sid] = 'present';
    }
    setOverrides(all);
  };

  const handleChangeScope = (nextDate: string, nextSlot: 'am' | 'pm') => {
    setDate(nextDate);
    setSlot(nextSlot);
    setOverrides({});
    setRemarkOverrides({});
  };

  const handleSubmit = async () => {
    if (submitMutation.isPending || students.length === 0) return;
    try {
      await submitMutation.mutateAsync({
        date,
        slot,
        statusMap: effectiveStatus,
        remarkMap: effectiveRemarks,
      });
      setOverrides({});
      setRemarkOverrides({});
      triggerSuccessHaptic();
      showToast(
        counts.abnormal > 0
          ? `考勤已提交并同步至小程序（${counts.abnormal} 人异常）`
          : '全员出勤已提交并同步至小程序',
        'success',
      );
      onClose();
    } catch (err) {
      if (isLikelyNetworkError(err) && activeClassId) {
        await enqueueOfflineHomeroomAction({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          kind: 'attendance_submit',
          label: `考勤点名 · ${date} ${slot === 'am' ? '上午' : '下午'}`,
          createdAt: Date.now(),
          payload: {
            classId: activeClassId,
            date,
            slot,
            statusMap: effectiveStatus,
            remarkMap: effectiveRemarks,
          },
        });
        setOverrides({});
        setRemarkOverrides({});
        triggerSuccessHaptic();
        showToast('当前弱网，考勤已存入离线待传队列，联网后自动补传', 'info');
        onClose();
        return;
      }
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '提交考勤失败', 'error');
    }
  };

  const handleCopyGroupSummary = async () => {
    const lateNames: string[] = [];
    const leaveNames: string[] = [];
    const absentNames: string[] = [];
    for (const st of students) {
      const sid = st._id || st.id || '';
      const status = effectiveStatus[sid] ?? 'present';
      if (status === 'late') lateNames.push(st.name);
      else if (status === 'leave') leaveNames.push(st.name);
      else if (status === 'absent') absentNames.push(st.name);
    }
    const text = formatAttendanceGroupNotice({
      className: activeClassName,
      date,
      slot,
      lateNames,
      leaveNames,
      absentNames,
    });
    const ok = await copyTextToClipboard(text);
    if (ok) {
      triggerSuccessHaptic();
      showToast('考勤汇总文案已复制，可直接粘贴发群', 'success');
    }
  };

  const todayIso = getTodayIso();
  const yesterdayIso = offsetIsoDate(-1);

  return (
    <Sheet
      visible={visible}
      title={`考勤点名${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={onClose}
      trailingLabel="全员出勤"
      onTrailingPress={handleSetAllPresent}>
      <View style={{ gap: spacing.md }}>
        {/* Date & Slot Controls */}
        <View style={styles.controlsRow}>
          <View style={styles.dateChips}>
            {[
              { iso: todayIso, label: '今天' },
              { iso: yesterdayIso, label: '昨天' },
            ].map((item) => {
              const active = date === item.iso;
              return (
                <Pressable
                  key={item.iso}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    handleChangeScope(item.iso, slot);
                  }}
                  style={[
                    styles.dateChip,
                    {
                      borderRadius: radii.sm,
                      backgroundColor: active ? colors.text : colors.surfaceSoft,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      { color: active ? colors.canvas : colors.textMuted, fontWeight: '600' },
                    ]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
            <Text style={[typography.caption1, { color: colors.textDim, marginLeft: 4 }]}>
              {date}
            </Text>
            {!attendanceQuery.isLoading ? (
              <Pill
                label={hasSubmitted ? '已打卡同步' : '待提交打卡'}
                tone={hasSubmitted ? 'neutral' : 'accent'}
                dot={!hasSubmitted}
              />
            ) : null}
          </View>
          <View style={{ width: 124 }}>
            <SegmentedControl<'am' | 'pm'>
              value={slot}
              onChange={(next) => handleChangeScope(date, next)}
              options={[
                { value: 'am', label: '上午' },
                { value: 'pm', label: '下午' },
              ]}
            />
          </View>
        </View>

        {/* Live Summary Metric Bar */}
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
              value={counts.late}
              lineHeight={24}
              style={{
                ...typography.title3,
                color: counts.late > 0 ? colors.accent : colors.text,
                fontWeight: '700',
              }}
            />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>迟到</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.separator }]} />
          <View style={styles.metricCell}>
            <RollingNumber
              value={counts.leave}
              lineHeight={24}
              style={{ ...typography.title3, color: colors.text, fontWeight: '700' }}
            />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>请假</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.separator }]} />
          <View style={styles.metricCell}>
            <RollingNumber
              value={counts.absent}
              lineHeight={24}
              style={{
                ...typography.title3,
                color: counts.absent > 0 ? colors.accent : colors.text,
                fontWeight: '700',
              }}
            />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>缺勤</Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <SearchField value={search} onChangeText={setSearch} placeholder="按姓名或学号筛选学生" />
          </View>
          <Button
            title="复制汇总"
            icon="doc.on.doc"
            variant="secondary"
            size="sm"
            onPress={() => void handleCopyGroupSummary()}
          />
        </View>

        {studentsQuery.isLoading || attendanceQuery.isLoading ? (
          <View style={{ gap: spacing.sm }}>
            <SkeletonCard lines={2} />
            <SkeletonCard lines={2} />
          </View>
        ) : filteredStudents.length > 0 ? (
          <GroupedList variant="flat" footer="点击任意学生行循环切换：出勤 → 迟到 → 请假 → 缺勤。">
            {filteredStudents.map((st) => {
              const sid = st._id || st.id || '';
              const status = effectiveStatus[sid] ?? 'present';
              const meta = STATUS_META[status];
              const isAbnormal = status !== 'present';
              return (
                <View key={sid}>
                  <Row
                    title={st.name}
                    subtitle={
                      st.no ? `学号 #${st.no}${st.seatNo ? ` · 座号 ${st.seatNo}` : ''}` : undefined
                    }
                    onPress={() => handleCycleStatus(sid)}
                    trailing={<Pill label={meta.label} tone={meta.tone} dot={isAbnormal} />}
                  />
                  {isAbnormal ? (
                    <View style={[styles.remarkWrap, { gap: 6 }]}>
                      <TextInput
                        value={effectiveRemarks[sid] || ''}
                        onChangeText={(val) =>
                          setRemarkOverrides((prev) => ({ ...prev, [sid]: val }))
                        }
                        placeholder={`为 ${st.name} 添加${meta.label}备注（可选）…`}
                        placeholderTextColor={colors.textDim}
                        style={[
                          typography.footnote,
                          styles.remarkInput,
                          {
                            color: colors.text,
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.border,
                            borderRadius: radii.sm,
                          },
                        ]}
                      />
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          onClose();
                          router.push({
                            pathname: '/chat',
                            params: {
                              prompt: buildParentDraftPrompt({
                                studentName: st.name,
                                className: activeClassName,
                                scenario: `${date} ${slot === 'am' ? '上午' : '下午'}考勤${meta.label}沟通`,
                                facts: effectiveRemarks[sid] || `${st.name}今日${slot === 'am' ? '上午' : '下午'}${meta.label}`,
                              }),
                            },
                          } as unknown as Href);
                        }}
                        style={{ alignSelf: 'flex-start', paddingVertical: 2 }}>
                        <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                          ✦ AI 一键起草给 {st.name} 家长的微信话术
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </GroupedList>
        ) : (
          <EmptyState icon="person.2" title="暂无学生名单" />
        )}

        <TactilePushButton
          title={
            submitMutation.isPending
              ? '正在同步考勤…'
              : counts.abnormal > 0
                ? `提交考勤（${counts.abnormal} 人异常）`
                : '提交全员出勤'
          }
          icon="checkmark"
          loading={submitMutation.isPending}
          disabled={submitMutation.isPending || students.length === 0}
          onPress={() => void handleSubmit()}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dateChips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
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
  remarkWrap: {
    paddingBottom: 10,
    paddingHorizontal: 4,
  },
  remarkInput: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
