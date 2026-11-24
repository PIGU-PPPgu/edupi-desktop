import { type Href, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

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
  Pill,
  RollingNumber,
  SearchField,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SymbolIcon,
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

const STATUS_META: Record<
  WslhAttendanceStatus,
  { label: string; color: string; bgLight: string; bgDark: string }
> = {
  present: {
    label: '出勤',
    color: '#16A34A',
    bgLight: 'rgba(22, 163, 74, 0.08)',
    bgDark: 'rgba(34, 197, 94, 0.14)',
  },
  late: {
    label: '迟到',
    color: '#D97706',
    bgLight: 'rgba(217, 119, 6, 0.12)',
    bgDark: 'rgba(245, 158, 11, 0.18)',
  },
  leave: {
    label: '请假',
    color: '#2563EB',
    bgLight: 'rgba(37, 99, 235, 0.12)',
    bgDark: 'rgba(96, 165, 250, 0.18)',
  },
  absent: {
    label: '缺勤',
    color: '#DC2626',
    bgLight: 'rgba(220, 38, 38, 0.12)',
    bgDark: 'rgba(248, 113, 113, 0.2)',
  },
};

type BrushMode = 'cycle' | WslhAttendanceStatus;
type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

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
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const { activeClassId, activeClassName } = useWslhSession();

  const [date, setDate] = useState(() => getTodayIso());
  const [slot, setSlot] = useState<'am' | 'pm'>(() => (new Date().getHours() < 12 ? 'am' : 'pm'));
  const [brush, setBrush] = useState<BrushMode>('cycle');
  const [search, setSearch] = useState('');
  const [overrides, setOverrides] = useState<Record<string, WslhAttendanceStatus>>({});
  const [remarkOverrides, setRemarkOverrides] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [remarkTarget, setRemarkTarget] = useState<{ id: string; name: string } | null>(null);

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
    return { ...serverRemarkMap, ...remarkOverrides };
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

  // Serialized auto-save queue (400ms debounce) — never loses a tap or races requests
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const pendingPayloadRef = useRef<{
    date: string;
    slot: 'am' | 'pm';
    statusMap: Record<string, WslhAttendanceStatus>;
    remarkMap: Record<string, string>;
    toastText?: string;
  } | null>(null);

  const flushPersist = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      while (pendingPayloadRef.current) {
        const payload = pendingPayloadRef.current;
        pendingPayloadRef.current = null;
        if (Object.keys(payload.statusMap).length === 0) continue;
        setSaveState('saving');
        try {
          await submitMutation.mutateAsync({
            date: payload.date,
            slot: payload.slot,
            statusMap: payload.statusMap,
            remarkMap: payload.remarkMap,
          });
          if (payload.toastText) {
            triggerSuccessHaptic();
            showToast(payload.toastText, 'success');
          }
          setSaveState(pendingPayloadRef.current ? 'pending' : 'saved');
        } catch (err) {
          if (isLikelyNetworkError(err) && activeClassId) {
            await enqueueOfflineHomeroomAction({
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              kind: 'attendance_submit',
              label: `考勤点名 · ${payload.date} ${payload.slot === 'am' ? '上午' : '下午'}`,
              createdAt: Date.now(),
              payload: {
                classId: activeClassId,
                date: payload.date,
                slot: payload.slot,
                statusMap: payload.statusMap,
                remarkMap: payload.remarkMap,
              },
            });
            setSaveState('saved');
            showToast('弱网已暂存离线队列，联网后自动同步', 'info');
          } else {
            setSaveState('error');
            triggerErrorHaptic();
            showToast(err instanceof Error ? err.message : '自动保存失败，可点击重试', 'error');
          }
        }
      }
    } finally {
      inFlightRef.current = false;
    }
  };

  const scheduleAutoSave = (
    nextStatusMap: Record<string, WslhAttendanceStatus>,
    nextRemarkMap: Record<string, string>,
    options: { immediate?: boolean; toastText?: string } = {},
  ) => {
    if (Object.keys(nextStatusMap).length === 0) return;
    pendingPayloadRef.current = {
      date,
      slot,
      statusMap: nextStatusMap,
      remarkMap: nextRemarkMap,
      toastText: options.toastText,
    };
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (options.immediate) {
      void flushPersist();
      return;
    }
    setSaveState('pending');
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flushPersist();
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

  const handleClose = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (pendingPayloadRef.current) {
      void flushPersist();
    }
    setRemarkTarget(null);
    onClose();
  };

  const handleTapStudent = (sid: string) => {
    triggerSelectionHaptic();
    const cur = effectiveStatus[sid] ?? 'present';
    const next: WslhAttendanceStatus =
      brush === 'cycle'
        ? STATUS_CYCLE[(STATUS_CYCLE.indexOf(cur) + 1) % STATUS_CYCLE.length]
        : cur === brush
          ? 'present'
          : brush;
    const nextOverrides = { ...overrides, [sid]: next };
    const nextStatusMap = { ...effectiveStatus, [sid]: next };
    setOverrides(nextOverrides);
    scheduleAutoSave(nextStatusMap, effectiveRemarks);
  };

  const handleSetAllPresentAndSave = () => {
    if (students.length === 0) return;
    triggerLightHaptic();
    const all: Record<string, WslhAttendanceStatus> = {};
    for (const st of students) {
      const sid = st._id || st.id || '';
      if (sid) all[sid] = 'present';
    }
    setOverrides(all);
    scheduleAutoSave(all, effectiveRemarks, {
      immediate: true,
      toastText: `${slot === 'am' ? '上午' : '下午'}全员出勤已归档并同步小程序`,
    });
  };

  const handleRemarkChange = (sid: string, text: string) => {
    const nextRemarks = { ...remarkOverrides, [sid]: text };
    setRemarkOverrides(nextRemarks);
    scheduleAutoSave(effectiveStatus, { ...serverRemarkMap, ...nextRemarks });
  };

  const handleChangeScope = (nextDate: string, nextSlot: 'am' | 'pm') => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (pendingPayloadRef.current) {
      void flushPersist();
    }
    setDate(nextDate);
    setSlot(nextSlot);
    setOverrides({});
    setRemarkOverrides({});
    setSaveState('idle');
    setRemarkTarget(null);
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

  const statusPillLabel =
    saveState === 'saving'
      ? '同步中…'
      : saveState === 'pending'
        ? '即将自动保存…'
        : saveState === 'error'
          ? '同步失败 · 点保存重试'
          : saveState === 'saved' || hasSubmitted
            ? '已自动同步 ✓'
            : '待提交打卡';

  return (
    <Sheet
      visible={visible}
      title={`考勤点名${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={handleClose}
      trailingLabel="全员出勤"
      trailingDisabled={students.length === 0 || saveState === 'saving'}
      onTrailingPress={handleSetAllPresentAndSave}>
      <View style={{ gap: spacing.md }}>
        {/* Date, Slot & Live Auto-Save Status */}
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
            <Text style={[typography.caption1, { color: colors.textDim }]}>{date.slice(5)}</Text>
            {!attendanceQuery.isLoading ? (
              <Pill
                label={statusPillLabel}
                tone={saveState === 'error' || (!hasSubmitted && saveState === 'idle') ? 'accent' : 'neutral'}
                dot={saveState === 'saving' || saveState === 'pending' || (!hasSubmitted && saveState === 'idle')}
              />
            ) : null}
          </View>
        </View>

        <SegmentedControl<'am' | 'pm'>
          value={slot}
          onChange={(next) => handleChangeScope(date, next)}
          options={[
            { value: 'am', label: '上午出勤' },
            { value: 'pm', label: '下午出勤' },
          ]}
        />

        {/* Compact 4-Column Live Counters */}
        <View
          style={[
            styles.summaryBar,
            { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
          ]}>
          <View style={styles.summaryCell}>
            <RollingNumber
              value={counts.present}
              lineHeight={22}
              style={{ ...typography.headline, color: STATUS_META.present.color, fontWeight: '700' }}
            />
            <Text style={[typography.caption2, { color: colors.textMuted }]}>出勤</Text>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: colors.separator }]} />
          <View style={styles.summaryCell}>
            <RollingNumber
              value={counts.late}
              lineHeight={22}
              style={{ ...typography.headline, color: counts.late > 0 ? STATUS_META.late.color : colors.text, fontWeight: '700' }}
            />
            <Text style={[typography.caption2, { color: colors.textMuted }]}>迟到</Text>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: colors.separator }]} />
          <View style={styles.summaryCell}>
            <RollingNumber
              value={counts.leave}
              lineHeight={22}
              style={{ ...typography.headline, color: counts.leave > 0 ? STATUS_META.leave.color : colors.text, fontWeight: '700' }}
            />
            <Text style={[typography.caption2, { color: colors.textMuted }]}>请假</Text>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: colors.separator }]} />
          <View style={styles.summaryCell}>
            <RollingNumber
              value={counts.absent}
              lineHeight={22}
              style={{ ...typography.headline, color: counts.absent > 0 ? STATUS_META.absent.color : colors.text, fontWeight: '700' }}
            />
            <Text style={[typography.caption2, { color: colors.textMuted }]}>缺勤</Text>
          </View>
        </View>

        {/* Quick-Paint Brush Bar + Search */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.brushRow}>
          {(
            [
              { key: 'cycle', label: '循环点选' },
              { key: 'absent', label: '标缺勤' },
              { key: 'late', label: '标迟到' },
              { key: 'leave', label: '标请假' },
              { key: 'present', label: '标出勤' },
            ] as const
          ).map((b) => {
            const active = brush === b.key;
            const tint = b.key !== 'cycle' ? STATUS_META[b.key].color : colors.text;
            return (
              <Pressable
                key={b.key}
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  setBrush(b.key);
                }}
                style={[
                  styles.brushChip,
                  {
                    borderRadius: radii.pill,
                    backgroundColor: active ? tint : colors.surfaceSoft,
                    borderColor: active ? tint : colors.border,
                  },
                ]}>
                <Text
                  style={[
                    typography.caption1,
                    {
                      color: active ? '#FFFFFF' : colors.textMuted,
                      fontWeight: active ? '600' : '500',
                    },
                  ]}>
                  {b.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <SearchField value={search} onChangeText={setSearch} placeholder="按姓名或学号快搜" />

        {/* Mini-Program Style 4-Column Compact Student Card Grid */}
        {studentsQuery.isLoading || attendanceQuery.isLoading ? (
          <View style={{ gap: spacing.xs }}>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </View>
        ) : filteredStudents.length > 0 ? (
          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption2, { color: colors.textDim }]}>
              轻点学生卡片即刻切换并 0.4 秒自动同步小程序；异常学生可点底部「备注」。
            </Text>
            <View style={styles.studentGrid}>
              {filteredStudents.map((st) => {
                const sid = st._id || st.id || '';
                const status = effectiveStatus[sid] ?? 'present';
                const meta = STATUS_META[status];
                const isAbnormal = status !== 'present';
                const remark = effectiveRemarks[sid] || '';
                return (
                  <View
                    key={sid}
                    style={[
                      styles.gridCard,
                      {
                        borderRadius: radii.md,
                        backgroundColor: isAbnormal
                          ? isDark
                            ? meta.bgDark
                            : meta.bgLight
                          : colors.surfaceSoft,
                        borderColor: isAbnormal ? meta.color : colors.separator,
                        borderWidth: isAbnormal ? 1.5 : StyleSheet.hairlineWidth,
                      },
                    ]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${st.name}，${meta.label}`}
                      onPress={() => handleTapStudent(sid)}
                      style={styles.gridTapArea}>
                      {st.no ? (
                        <Text style={[typography.caption2, { color: colors.textDim, fontSize: 10 }]}>
                          #{st.no}
                        </Text>
                      ) : null}
                      <Text
                        numberOfLines={1}
                        style={[
                          typography.footnote,
                          {
                            color: colors.text,
                            fontWeight: isAbnormal ? '700' : '600',
                          },
                        ]}>
                        {st.name}
                      </Text>
                      <Text
                        style={[
                          typography.caption2,
                          { color: meta.color, fontWeight: '700', marginTop: 2 },
                        ]}>
                        {meta.label}
                      </Text>
                    </Pressable>
                    {isAbnormal ? (
                      <Pressable
                        hitSlop={4}
                        onPress={() => {
                          triggerLightHaptic();
                          setRemarkTarget({ id: sid, name: st.name });
                        }}
                        style={[
                          styles.remarkChip,
                          {
                            borderRadius: radii.xs,
                            backgroundColor: remark ? colors.accentSoft : colors.surface,
                          },
                        ]}>
                        <Text
                          numberOfLines={1}
                          style={[
                            typography.caption2,
                            {
                              color: remark ? colors.accent : colors.textMuted,
                              fontSize: 10,
                              fontWeight: '600',
                            },
                          ]}>
                          {remark ? '已备注' : '+备注'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ) : (
          <EmptyState icon="person.2" title="未找到学生" />
        )}

        {/* Inline Remark Editor for Tapped Abnormal Student */}
        {remarkTarget ? (
          <View
            style={[
              styles.remarkBox,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]}>
            <View style={styles.remarkBoxHead}>
              <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                {remarkTarget.name} · 考勤备注（自动保存）
              </Text>
              <Pressable hitSlop={8} onPress={() => setRemarkTarget(null)}>
                <SymbolIcon name="xmark.circle.fill" size={16} color={colors.textDim} />
              </Pressable>
            </View>
            <TextInput
              value={effectiveRemarks[remarkTarget.id] || ''}
              onChangeText={(txt) => handleRemarkChange(remarkTarget.id, txt)}
              placeholder="例如：病假已联系家长、公交晚点"
              placeholderTextColor={colors.textDim}
              style={[
                typography.footnote,
                styles.remarkInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderRadius: radii.sm,
                },
              ]}
            />
          </View>
        ) : null}

        {/* Bottom Utility Actions */}
        <View style={styles.actionRow}>
          <Button
            title={saveState === 'saving' ? '正在同步…' : hasSubmitted || saveState === 'saved' ? '立即重新同步' : '立即归档考勤'}
            icon="checkmark"
            variant={saveState === 'error' || (!hasSubmitted && saveState === 'idle') ? 'accent' : 'secondary'}
            size="sm"
            loading={saveState === 'saving'}
            disabled={students.length === 0}
            onPress={() =>
              scheduleAutoSave(effectiveStatus, effectiveRemarks, {
                immediate: true,
                toastText:
                  counts.abnormal > 0
                    ? `考勤已同步小程序（${counts.abnormal} 人异常）`
                    : '全员出勤已归档并同步小程序',
              })
            }
            style={{ flex: 1 }}
          />
          <Button
            title="复制发群"
            icon="doc.on.doc"
            variant="secondary"
            size="sm"
            onPress={() => void handleCopyGroupSummary()}
          />
          {counts.abnormal > 0 ? (
            <Button
              title="家校话术"
              icon="sparkles"
              variant="secondary"
              size="sm"
              onPress={() => {
                const abnormals = students
                  .filter((st) => (effectiveStatus[st._id || st.id || ''] ?? 'present') !== 'present')
                  .map(
                    (st) =>
                      `${st.name}（${STATUS_META[effectiveStatus[st._id || st.id || ''] ?? 'present'].label}）`,
                  );
                handleClose();
                router.push({
                  pathname: '/chat',
                  params: {
                    prompt: buildParentDraftPrompt({
                      studentName: abnormals.join('、'),
                      className: activeClassName,
                      scenario: `${date} ${slot === 'am' ? '上午' : '下午'}考勤异常核实`,
                    }),
                  },
                } as unknown as Href);
              }}
            />
          ) : null}
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateChips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  dateChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 8,
  },
  summaryCell: {
    flex: 1,
    alignItems: 'center',
    gap: 1,
  },
  summaryDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 3,
  },
  brushRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  brushChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  studentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  gridCard: {
    width: '23.2%',
    minHeight: 74,
    paddingVertical: 7,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  gridTapArea: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  remarkChip: {
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  remarkBox: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  remarkBoxHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  remarkInput: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
