import { useQuery } from '@tanstack/react-query';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { type MobileCalendarItem, type MobileTimetableItem } from '@/api';
import { triggerHeadlessJob } from '@/api/headlessJobs';
import { fetchTempScheduleOverrides } from '@/api/l4AndSpace';
import {
  useWslhAddScheduleItemMutation,
  useWslhClassTimetableQuery,
  useWslhDeleteScheduleItemMutation,
  useWslhScheduleQuery,
} from '@/api/wslh/queries';
import type { WslhScheduleItem } from '@/api/wslh/types';
import { AccountSheet } from '@/components/AccountSheet';
import { CalendarImportSheet } from '@/components/CalendarImportSheet';
import { ClassBellScheduleSheet } from '@/components/ClassBellScheduleSheet';
import { HeadlessJobsBanner } from '@/components/HeadlessJobsBanner';
import { ScheduleCoreDrawer } from '@/components/ScheduleCoreDrawer';
import { TempScheduleOverrideSheet } from '@/components/TempScheduleOverrideSheet';
import { WeeklyTimetableGrid } from '@/components/WeeklyTimetableGrid';
import { useClassBellSettings } from '@/state/classBellStore';
import {
  useAddCalendarItemMutation,
  useAddTimetableSlotMutation,
  useDashboardData,
  useDeleteScheduleItemMutation,
  usePullToRefresh,
  useUpdateScheduleItemMutation,
} from '@/state/queries';
import { useSession } from '@/state/session';
import { useWslhSession } from '@/state/wslhSession';
import { formatDeliverableBadge } from '@/utils/calendarMerge';
import { exportHtmlPdfAndShare } from '@/utils/artifactExport';
import { buildWeeklyTimetablePrintHtml } from '@/utils/timetablePrintHtml';
import {
  computeTodaySlotHighlights,
  formatPeriodStartTime,
} from '@/utils/timetableVisualHelpers';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  IconButton,
  Pill,
  Row,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import {
  formatDateRange,
  formatPeriodLabel,
  formatRelativeDayBadge,
  formatWeekdayLabel,
  getTodayIso,
  splitDatedItemsUpcomingAndPast,
} from '@/utils/date';

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 7];

const WSLH_SCHEDULE_TYPES = [
  { value: 'todo', label: '待办' },
  { value: 'meeting', label: '班会' },
  { value: 'exam', label: '考试' },
  { value: 'activity', label: '活动' },
  { value: 'home_school', label: '家校' },
] as const;

function formatWslhScheduleType(raw?: string): string {
  if (!raw) return '待办';
  const hit = WSLH_SCHEDULE_TYPES.find((t) => t.value === raw);
  return hit ? hit.label : raw;
}

function normalizeWeekdayNumber(day: string | number | null | undefined): number {
  if (typeof day === 'number') return day >= 1 && day <= 7 ? day : 1;
  const raw = String(day ?? '').trim().toLowerCase();
  if (/^[1-7]$/.test(raw)) return Number.parseInt(raw, 10);
  if (raw.includes('一') || raw.startsWith('mon')) return 1;
  if (raw.includes('二') || raw.startsWith('tue')) return 2;
  if (raw.includes('三') || raw.startsWith('wed')) return 3;
  if (raw.includes('四') || raw.startsWith('thu')) return 4;
  if (raw.includes('五') || raw.startsWith('fri')) return 5;
  if (raw.includes('六') || raw.startsWith('sat')) return 6;
  if (raw.includes('日') || raw.includes('天') || raw.startsWith('sun')) return 7;
  return 1;
}

function formatCompactMonthDay(isoDate: string | null | undefined): string {
  if (!isoDate) return '待定';
  const match = /^\d{4}-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return '—';
  return `${Number.parseInt(match[1], 10)}/${Number.parseInt(match[2], 10)}`;
}

export default function ScheduleScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const params = useLocalSearchParams<{ sharedFileUri?: string; sharedFileName?: string }>();
  const { query, timetable, calendar, upcomingCalendar, pastCalendar } = useDashboardData();
  const { workspaceId } = useSession();
  const todayIso = getTodayIso();
  const wslh = useWslhSession();
  const addCalendarMutation = useAddCalendarItemMutation();
  const addTimetableMutation = useAddTimetableSlotMutation();
  const updateScheduleMutation = useUpdateScheduleItemMutation();
  const deleteScheduleMutation = useDeleteScheduleItemMutation();

  const [mode, setMode] = useState<'timetable' | 'calendar' | 'wslh'>('timetable');
  const [timetableView, setTimetableView] = useState<'grid' | 'list'>('grid');
  const [importSheetOpen, setImportSheetOpen] = useState(false);
  const [coreScheduleOpen, setCoreScheduleOpen] = useState(false);
  const [tempOverrideOpen, setTempOverrideOpen] = useState(false);
  const [bellSheetOpen, setBellSheetOpen] = useState(false);
  const { settings: bellSettings } = useClassBellSettings();
  const tempOverridesQuery = useQuery({
    queryKey: ['temp-schedule-overrides', workspaceId],
    queryFn: () => fetchTempScheduleOverrides(workspaceId!),
    enabled: Boolean(workspaceId),
    staleTime: 20_000,
  });
  const activeTempOverrides = tempOverridesQuery.data?.active_overrides ?? [];

  // Render THIS WEEK'S effective timetable (applying active temp overrides) on both grid & list!
  const displayTimetable = useMemo<MobileTimetableItem[]>(() => {
    const eff = tempOverridesQuery.data?.effective_slots;
    if (activeTempOverrides.length === 0 || !Array.isArray(eff) || eff.length === 0) {
      return timetable;
    }
    return eff.map((slot) => {
      const badgePrefix = slot.override_badge ? `[${slot.override_badge}] ` : '';
      const baseNote = slot.notes ? String(slot.notes) : '';
      return {
        id: slot.input_id,
        day_of_week: slot.day_of_week,
        period: slot.period,
        subject: slot.is_cancelled
          ? `${slot.override_badge || '停课'} · ${slot.subject || '原课'}`
          : slot.subject,
        class_name: slot.class_name || null,
        notes: `${badgePrefix}${baseNote}`.trim() || null,
      };
    });
  }, [activeTempOverrides.length, tempOverridesQuery.data?.effective_slots, timetable]);
  const [sharedImportFile, setSharedImportFile] = useState<{ uri: string; name: string } | null>(
    null,
  );
  const handledSharedUriRef = useRef<string | null>(null);

  useEffect(() => {
    const uri = typeof params.sharedFileUri === 'string' ? params.sharedFileUri.trim() : '';
    if (!uri || handledSharedUriRef.current === uri) return;
    handledSharedUriRef.current = uri;
    const name =
      typeof params.sharedFileName === 'string' && params.sharedFileName.trim()
        ? params.sharedFileName.trim()
        : 'shared-calendar.ics';
    setMode('calendar');
    setSharedImportFile({ uri, name });
    setImportSheetOpen(true);
  }, [params.sharedFileName, params.sharedFileUri]);
  const [wslhYear, setWslhYear] = useState(() => new Date().getFullYear());
  const [wslhMonth, setWslhMonth] = useState(() => new Date().getMonth() + 1);
  const wslhScheduleQuery = useWslhScheduleQuery(wslhYear, wslhMonth, wslh.linked);
  const wslhTimetableQuery = useWslhClassTimetableQuery(wslh.linked);
  const addWslhScheduleMutation = useWslhAddScheduleItemMutation(wslhYear, wslhMonth);
  const deleteWslhScheduleMutation = useWslhDeleteScheduleItemMutation(wslhYear, wslhMonth);
  const [selectedWslhEvent, setSelectedWslhEvent] = useState<WslhScheduleItem | null>(null);
  const [wslhFormOpen, setWslhFormOpen] = useState(false);
  const [wslhTitle, setWslhTitle] = useState('');
  const [wslhDate, setWslhDate] = useState(getTodayIso());
  const [wslhType, setWslhType] = useState<string>('todo');
  const [wslhNotes, setWslhNotes] = useState('');

  const activeMode: 'timetable' | 'calendar' | 'wslh' =
    !wslh.linked && mode === 'wslh' ? 'timetable' : mode;
  const wslhEvents = useMemo(
    () => (Array.isArray(wslhScheduleQuery.data) ? wslhScheduleQuery.data : []),
    [wslhScheduleQuery.data],
  );
  const { upcoming: upcomingWslhEvents, past: pastWslhEvents } = useMemo(
    () =>
      splitDatedItemsUpcomingAndPast(wslhEvents, (ev) => ev.date, {
        getEnd: (ev) => ev.endDate,
        getTitle: (ev) => ev.title,
        todayIso,
      }),
    [todayIso, wslhEvents],
  );

  const shiftWslhMonth = (delta: number) => {
    const d = new Date(wslhYear, wslhMonth - 1 + delta, 1);
    setWslhYear(d.getFullYear());
    setWslhMonth(d.getMonth() + 1);
  };

  const [accountOpen, setAccountOpen] = useState(false);
  const [selectedCalendar, setSelectedCalendar] = useState<MobileCalendarItem | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<MobileTimetableItem | null>(null);
  const [preppingSlot, setPreppingSlot] = useState(false);
  const [exportingTimetablePdf, setExportingTimetablePdf] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingKind, setEditingKind] = useState<'timetable' | 'calendar'>('timetable');
  const [editingId, setEditingId] = useState<string | null>(null);

  // Timetable form state
  const [slotDay, setSlotDay] = useState(1);
  const [slotPeriod, setSlotPeriod] = useState('1');
  const [slotSubject, setSlotSubject] = useState('');
  const [slotClass, setSlotClass] = useState('');
  const [slotNotes, setSlotNotes] = useState('');

  // Calendar form state
  const [calName, setCalName] = useState('');
  const [calDate, setCalDate] = useState(getTodayIso());
  const [calType, setCalType] = useState('教学安排');
  const [calNotes, setCalNotes] = useState('');

  const todayWeekday = (() => {
    const jsDay = new Date().getDay();
    return jsDay === 0 ? 7 : jsDay;
  })();

  const todaySlotHighlights = useMemo(() => {
    const now = new Date();
    return computeTodaySlotHighlights(
      displayTimetable,
      todayWeekday,
      now.getHours() * 60 + now.getMinutes(),
      bellSettings,
    );
  }, [bellSettings, displayTimetable, todayWeekday]);

  const groupedTimetable = useMemo(() => {
    const groups = new Map<number, MobileTimetableItem[]>();
    for (const slot of displayTimetable) {
      const dayNum = normalizeWeekdayNumber(slot.day_of_week);
      const list = groups.get(dayNum) ?? [];
      list.push(slot);
      groups.set(dayNum, list);
    }
    return WEEKDAY_ORDER.filter((day) => (groups.get(day)?.length ?? 0) > 0).map((day) => ({
      day,
      label: formatWeekdayLabel(day) || `周${day}`,
      slots: groups.get(day)!,
    }));
  }, [displayTimetable]);

  const groupedWslhTimetable = useMemo(() => {
    const entries = wslhTimetableQuery.data?.entries;
    if (!Array.isArray(entries) || entries.length === 0) return [];
    const groups = new Map<number, typeof entries>();
    for (const entry of entries) {
      const dayNum = normalizeWeekdayNumber(entry.dayOfWeek);
      const list = groups.get(dayNum) ?? [];
      list.push(entry);
      groups.set(dayNum, list);
    }
    return WEEKDAY_ORDER.filter((day) => (groups.get(day)?.length ?? 0) > 0).map((day) => ({
      day,
      label: formatWeekdayLabel(day) || `周${day}`,
      entries: groups.get(day)!.slice().sort((a, b) => a.lessonNo - b.lessonNo),
    }));
  }, [wslhTimetableQuery.data]);

  const openAddSheet = () => {
    if (activeMode === 'wslh') {
      setWslhTitle('');
      setWslhDate(getTodayIso());
      setWslhType('todo');
      setWslhNotes('');
      setWslhFormOpen(true);
      return;
    }
    setEditingKind(activeMode === 'calendar' ? 'calendar' : 'timetable');
    setEditingId(null);
    setSlotDay(todayWeekday);
    setSlotPeriod('1');
    setSlotSubject('');
    setSlotClass('');
    setSlotNotes('');
    setCalName('');
    setCalDate(getTodayIso());
    setCalType('教学安排');
    setCalNotes('');
    setFormOpen(true);
  };

  const openAddSlotAt = (dayOfWeek: number, period: number) => {
    setEditingKind('timetable');
    setEditingId(null);
    setSlotDay(dayOfWeek);
    setSlotPeriod(String(period));
    setSlotSubject('');
    setSlotClass('');
    setSlotNotes('');
    setFormOpen(true);
  };

  const openEditSlot = (slot: MobileTimetableItem) => {
    setSelectedSlot(null);
    setEditingKind('timetable');
    setEditingId(slot.id);
    setSlotDay(normalizeWeekdayNumber(slot.day_of_week));
    setSlotPeriod(String(slot.period ?? 1));
    setSlotSubject(slot.subject || '');
    setSlotClass(slot.class_name || '');
    setSlotNotes(slot.notes || '');
    setFormOpen(true);
  };

  const openEditCalendar = (item: MobileCalendarItem) => {
    setSelectedCalendar(null);
    setEditingKind('calendar');
    setEditingId(item.id);
    setCalName(item.name || '');
    setCalDate(item.date || getTodayIso());
    setCalType(item.type || '教学安排');
    setCalNotes(item.notes || '');
    setFormOpen(true);
  };

  const handleSaveTimetable = async () => {
    const periodNum = Number.parseInt(slotPeriod, 10);
    if (!slotSubject.trim() || !Number.isInteger(periodNum) || periodNum < 1 || periodNum > 12) {
      triggerErrorHaptic();
      showToast('请填写学科和有效节次（1-12）', 'warning');
      return;
    }
    try {
      if (editingId) {
        await updateScheduleMutation.mutateAsync({
          inputId: editingId,
          inputKind: 'timetable',
          payload: {
            day_of_week: slotDay,
            period: periodNum,
            subject: slotSubject.trim(),
            class_name: slotClass.trim() || null,
            notes: slotNotes.trim() || null,
          },
        });
        triggerSuccessHaptic();
        showToast('课节修改已同步', 'success');
      } else {
        await addTimetableMutation.mutateAsync({
          dayOfWeek: slotDay,
          period: periodNum,
          subject: slotSubject.trim(),
          className: slotClass.trim() || null,
          notes: slotNotes.trim() || null,
        });
        triggerSuccessHaptic();
        showToast('已新增课表安排并同步', 'success');
      }
      setFormOpen(false);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存课表失败', 'error');
    }
  };

  const handleSaveCalendar = async () => {
    if (!calName.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(calDate.trim())) {
      triggerErrorHaptic();
      showToast('请填写事项名称与 YYYY-MM-DD 日期', 'warning');
      return;
    }
    try {
      if (editingId) {
        await updateScheduleMutation.mutateAsync({
          inputId: editingId,
          inputKind: 'calendar',
          payload: {
            name: calName.trim(),
            date: calDate.trim(),
            type: calType.trim() || '教学安排',
            notes: calNotes.trim() || null,
          },
        });
        triggerSuccessHaptic();
        showToast('校历修改已同步', 'success');
      } else {
        await addCalendarMutation.mutateAsync({
          name: calName.trim(),
          date: calDate.trim(),
          type: calType.trim() || '教学安排',
          notes: calNotes.trim() || null,
        });
        triggerSuccessHaptic();
        showToast('已新增校历安排并同步', 'success');
      }
      setFormOpen(false);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存校历失败', 'error');
    }
  };

  const confirmDeleteInput = (inputId: string, label: string, onDone: () => void) => {
    Alert.alert('删除日程项', `确认删除「${label}」？删除后将从手机端与桌面端移除。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteScheduleMutation.mutateAsync(inputId);
              triggerSuccessHaptic();
              showToast('已删除日程项', 'success');
              onDone();
            } catch (err) {
              triggerErrorHaptic();
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const handleSaveWslhSchedule = async () => {
    const trimmedDate = wslhDate.trim();
    if (!wslhTitle.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      triggerErrorHaptic();
      showToast('请填写事项标题与 YYYY-MM-DD 日期', 'warning');
      return;
    }
    const parsedMonth = Number.parseInt(trimmedDate.slice(5, 7), 10) || wslhMonth;
    try {
      await addWslhScheduleMutation.mutateAsync({
        title: wslhTitle.trim(),
        date: trimmedDate,
        month: parsedMonth,
        type: wslhType || 'todo',
        description: wslhNotes.trim() || undefined,
      });
      triggerSuccessHaptic();
      showToast('已同步到万事留痕班务行事历', 'success');
      setWslhFormOpen(false);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存班务日程失败', 'error');
    }
  };

  const confirmDeleteWslhEvent = (item: WslhScheduleItem) => {
    Alert.alert('删除班务日程', `确认删除「${item.title}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteWslhScheduleMutation.mutateAsync(item.id || item._id || '');
              triggerSuccessHaptic();
              showToast('已删除班务日程', 'success');
              setSelectedWslhEvent(null);
            } catch (err) {
              triggerErrorHaptic();
              showToast(err instanceof Error ? err.message : '删除失败', 'error');
            }
          })();
        },
      },
    ]);
  };

  const savingForm =
    addTimetableMutation.isPending ||
    addCalendarMutation.isPending ||
    updateScheduleMutation.isPending;

  const handlePrintWeeklyTimetable = async () => {
    if (exportingTimetablePdf || displayTimetable.length === 0) return;
    setExportingTimetablePdf(true);
    try {
      const html = buildWeeklyTimetablePrintHtml({
        title: wslh.linked && wslh.activeClassName ? `${wslh.activeClassName} 周课表` : '本周教学周课表',
        slots: displayTimetable,
        activeOverridesCount: activeTempOverrides.length,
        printDate: todayIso,
      });
      await exportHtmlPdfAndShare({
        html,
        dialogTitle: '本周教学周课表 A4 打印版',
      });
      triggerSuccessHaptic();
      showToast('已生成白底省墨周课表 A4 PDF', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '生成周课表 PDF 失败', 'error');
    } finally {
      setExportingTimetablePdf(false);
    }
  };

  const { refreshing: scheduleRefreshing, onRefresh: onScheduleRefresh } = usePullToRefresh(
    async () => {
      await Promise.all([
        query.refetch(),
        ...(wslh.linked ? [wslhScheduleQuery.refetch(), wslhTimetableQuery.refetch()] : []),
      ]);
    },
  );

  return (
    <Screen
      title="日程"
      eyebrow={
        wslh.linked
          ? `周课表 ${timetable.length} · 校历 ${calendar.length} · 班务 ${wslhEvents.length}`
          : `周课表 ${timetable.length} 节 · 校历 ${calendar.length} 项`
      }
      background="plain"
      refreshing={scheduleRefreshing}
      onRefresh={onScheduleRefresh}
      headerLeft={
        <IconButton
          icon="chevron.left"
          accessibilityLabel="返回"
          variant="surface"
          size={34}
          onPress={() => router.back()}
        />
      }
      headerRight={
        <>
          <IconButton
            icon="doc.badge.plus"
            accessibilityLabel="导入校历"
            variant="ghost"
            size={34}
            onPress={() => {
              triggerSelectionHaptic();
              setImportSheetOpen(true);
            }}
          />
          <IconButton
            icon="plus"
            accessibilityLabel={
              activeMode === 'timetable'
                ? '新增课节'
                : activeMode === 'wslh'
                  ? '新增班务日程'
                  : '新增校历'
            }
            variant="accent"
            size={34}
            onPress={openAddSheet}
          />
          <IconButton
            icon="ellipsis"
            accessibilityLabel="账户与设置"
            variant="ghost"
            size={34}
            onPress={() => setAccountOpen(true)}
          />
        </>
      }>
      {wslh.linked ? (
        <SegmentedControl<'timetable' | 'calendar' | 'wslh'>
          value={activeMode}
          onChange={setMode}
          options={[
            { value: 'timetable', label: '周课表' },
            { value: 'calendar', label: '校历安排' },
            { value: 'wslh', label: '班务行事历' },
          ]}
        />
      ) : (
        <SegmentedControl<'timetable' | 'calendar'>
          value={activeMode === 'calendar' ? 'calendar' : 'timetable'}
          onChange={(v) => setMode(v)}
          options={[
            { value: 'timetable', label: '周课表' },
            { value: 'calendar', label: '校历安排' },
          ]}
        />
      )}

      {activeMode === 'timetable' ? (
        <>
          <View style={styles.twoCol}>
            <View style={{ flex: 1 }}>
              <Button
                title={
                  bellSettings.bellReminderEnabled
                    ? '作息铃声 · 已开提醒'
                    : '作息铃声设置'
                }
                icon="bell.badge.fill"
                variant={bellSettings.bellReminderEnabled ? 'accent' : 'secondary'}
                size="sm"
                onPress={() => {
                  triggerSelectionHaptic();
                  setBellSheetOpen(true);
                }}
                fullWidth
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={
                  activeTempOverrides.length > 0
                    ? `临时调课 (${activeTempOverrides.length})`
                    : '本周临时调课'
                }
                icon="calendar.badge.clock"
                variant={activeTempOverrides.length > 0 ? 'primary' : 'secondary'}
                size="sm"
                onPress={() => {
                  triggerSelectionHaptic();
                  setTempOverrideOpen(true);
                }}
                fullWidth
              />
            </View>
          </View>

          <View style={styles.twoCol}>
            <View style={{ flex: 1 }}>
              <Button
                title="冲突裁决 · 材料绑定"
                icon="link"
                variant="secondary"
                size="sm"
                onPress={() => setCoreScheduleOpen(true)}
                fullWidth
              />
            </View>
            {displayTimetable.length > 0 ? (
              <View style={{ flex: 1 }}>
                <Button
                  title={exportingTimetablePdf ? '生成 PDF…' : '打印本周课表'}
                  icon="printer"
                  variant="secondary"
                  size="sm"
                  loading={exportingTimetablePdf}
                  disabled={exportingTimetablePdf}
                  onPress={() => void handlePrintWeeklyTimetable()}
                  fullWidth
                />
              </View>
            ) : null}
          </View>

          {activeTempOverrides.length > 0 ? (
            <Card variant="soft" padding="sm">
              <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                本周有 {activeTempOverrides.length} 项临时调课生效（下周一 {tempOverridesQuery.data?.next_reset_date ?? ''} 自动复原）
              </Text>
              <Text style={[typography.caption2, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={2}>
                {activeTempOverrides.map((ov) => ov.description || `周${ov.day_of_week}第${ov.period}节`).join('；')}
              </Text>
            </Card>
          ) : null}
        </>
      ) : null}

      <HeadlessJobsBanner workspaceId={workspaceId} />

      {query.isLoading && activeMode !== 'wslh' ? (
        <View style={{ gap: spacing.sm }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={3} />
        </View>
      ) : activeMode === 'timetable' ? (
        groupedTimetable.length > 0 || (wslh.linked && groupedWslhTimetable.length > 0) ? (
          <View style={{ gap: spacing.lg }}>
            {timetable.length > 0 ? (
              <View style={{ gap: spacing.sm }}>
                {/* M117: Today's Quick Lesson Sequence Strip */}
                {todaySlotHighlights.todaySlots.length > 0 ? (
                  <View style={{ gap: 6 }}>
                    <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                      {`今日课序（共 ${todaySlotHighlights.todaySlots.length} 节 · 点开直达备课卡）`}
                    </Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 7 }}>
                      {todaySlotHighlights.todaySlots.map((slot) => {
                        const isLive = slot.id === todaySlotHighlights.liveSlotId;
                        const isNext = !isLive && slot.id === todaySlotHighlights.nextSlotId;
                        const startClock = formatPeriodStartTime(Number(slot.period ?? 0), bellSettings);
                        return (
                          <Pressable
                            key={`today-strip-${slot.id}`}
                            accessibilityRole="button"
                            onPress={() => {
                              triggerSelectionHaptic();
                              setSelectedSlot(slot);
                            }}
                            style={{
                              paddingHorizontal: 11,
                              paddingVertical: 7,
                              borderRadius: radii.md,
                              borderWidth: isLive || isNext ? 1 : StyleSheet.hairlineWidth,
                              borderColor: isLive
                                ? colors.accent
                                : isNext
                                  ? colors.accentBorder
                                  : colors.border,
                              backgroundColor: isLive
                                ? colors.accentSoft
                                : colors.surface,
                              gap: 2,
                              minWidth: 108,
                            }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                              <Text
                                style={[
                                  typography.caption2,
                                  {
                                    color: isLive || isNext ? colors.accent : colors.textDim,
                                    fontWeight: '700',
                                    fontVariant: ['tabular-nums'],
                                  },
                                ]}>
                                {`第${slot.period ?? ''}节${startClock ? ` · ${startClock}` : ''}`}
                              </Text>
                              {isLive ? (
                                <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                                  正在上
                                </Text>
                              ) : isNext ? (
                                <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                                  下节
                                </Text>
                              ) : null}
                            </View>
                            <Text
                              numberOfLines={1}
                              style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                              {[slot.subject || '课程', slot.class_name].filter(Boolean).join(' · ')}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : null}

                <View style={styles.viewToggleRow}>
                  <Text
                    style={[
                      typography.caption1,
                      { color: colors.textDim, flex: 1, fontVariant: ['tabular-nums'] },
                    ]}>
                    共 {timetable.length} 节周课表
                  </Text>
                  <View style={{ width: 148 }}>
                    <SegmentedControl<'grid' | 'list'>
                      value={timetableView}
                      onChange={setTimetableView}
                      options={[
                        { value: 'grid', label: '周网格' },
                        { value: 'list', label: '列表' },
                      ]}
                    />
                  </View>
                </View>

                {timetableView === 'grid' ? (
                  <WeeklyTimetableGrid
                    timetable={displayTimetable}
                    onSelectSlot={setSelectedSlot}
                    onQuickAddAt={openAddSlotAt}
                  />
                ) : (
                  <View style={{ gap: spacing.lg }}>
                    {groupedTimetable.map((group) => (
                      <View key={group.day} style={{ gap: spacing.xs }}>
                        <SectionHeader
                          title={group.day === todayWeekday ? `${group.label} · 今天` : group.label}
                        />
                        <GroupedList variant="flat">
                          {group.slots.map((slot) => (
                            <Row
                              key={slot.id}
                              title={slot.subject || '课程'}
                              subtitle={slot.notes || undefined}
                              leading={
                                <Text
                                  style={[
                                    typography.caption1,
                                    styles.leftCol,
                                    { color: colors.textDim },
                                  ]}>
                                  {formatPeriodLabel(slot.period) || '课节'}
                                </Text>
                              }
                              trailing={
                                slot.class_name ? <Pill label={slot.class_name} tone="neutral" /> : null
                              }
                              chevron
                              onPress={() => setSelectedSlot(slot)}
                            />
                          ))}
                        </GroupedList>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            ) : null}

            {wslh.linked && groupedWslhTimetable.length > 0 ? (
              <View style={{ gap: spacing.md }}>
                <SectionHeader
                  title={`万事留痕班级课表${wslh.activeClassName ? ` · ${wslh.activeClassName}` : ''}`}
                />
                {groupedWslhTimetable.map((group) => (
                  <View key={`wslh-day-${group.day}`} style={{ gap: spacing.xs }}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: colors.textMuted, fontWeight: '600', paddingHorizontal: 2 },
                      ]}>
                      {group.day === todayWeekday ? `${group.label} · 今天` : group.label}
                    </Text>
                    <GroupedList variant="flat">
                      {group.entries.map((entry) => (
                        <Row
                          key={`wslh-${group.day}-${entry.lessonNo}-${entry.subject}`}
                          title={entry.subject || '课程'}
                          subtitle={
                            [entry.teacherName, entry.room].filter(Boolean).join(' · ') || undefined
                          }
                          leading={
                            <Text
                              style={[
                                typography.caption1,
                                styles.leftCol,
                                { color: colors.textDim },
                              ]}>
                              {formatPeriodLabel(entry.lessonNo) || `第${entry.lessonNo}节`}
                            </Text>
                          }
                          trailing={<Pill label="班务同步" tone="neutral" />}
                        />
                      ))}
                    </GroupedList>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : (
          <EmptyState
            icon="calendar.badge.clock"
            title="暂无周课表"
            actionLabel="新增课节"
            onAction={openAddSheet}
          />
        )
      ) : activeMode === 'calendar' ? (
        <View style={{ gap: spacing.md }}>
          {calendar.length > 0 ? (
            <View style={{ gap: spacing.lg }}>
              {upcomingCalendar.length > 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <SectionHeader title={`即将到来 · ${upcomingCalendar.length} 项`} />
                  <GroupedList variant="flat">
                    {upcomingCalendar.map((item) => {
                      const rel = formatRelativeDayBadge(item.date, todayIso, item.end_date);
                      const deliv = formatDeliverableBadge(item as unknown as Record<string, unknown>);
                      return (
                        <Row
                          key={item.id}
                          title={item.name}
                          subtitle={
                            [
                              rel,
                              deliv.isDeliverable ? deliv.label : null,
                              item.notes || formatDateRange(item.date, item.end_date),
                            ]
                              .filter(Boolean)
                              .join(' · ') || undefined
                          }
                          subtitleLines={1}
                          leading={
                            <Text
                              style={[
                                typography.caption1,
                                styles.leftCol,
                                { color: rel === '今天' || rel === '明天' ? colors.accent : colors.textMuted },
                              ]}>
                              {formatCompactMonthDay(item.date)}
                            </Text>
                          }
                          trailing={
                            deliv.isDeliverable ? (
                              <Pill label={deliv.label} tone="success" />
                            ) : item.type ? (
                              <Pill label={item.type} tone="neutral" />
                            ) : null
                          }
                          chevron
                          onPress={() => setSelectedCalendar(item)}
                        />
                      );
                    })}
                  </GroupedList>
                </View>
              ) : null}

              {pastCalendar.length > 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <SectionHeader title={`已过日程 · ${pastCalendar.length} 项`} />
                  <GroupedList variant="flat">
                    {pastCalendar.map((item) => (
                      <Row
                        key={item.id}
                        title={item.name}
                        subtitle={item.notes || formatDateRange(item.date, item.end_date) || undefined}
                        subtitleLines={1}
                        leading={
                          <Text style={[typography.caption1, styles.leftCol, { color: colors.textDim }]}>
                            {formatCompactMonthDay(item.date)}
                          </Text>
                        }
                        trailing={item.type ? <Pill label={item.type} tone="neutral" /> : null}
                        chevron
                        onPress={() => setSelectedCalendar(item)}
                      />
                    ))}
                  </GroupedList>
                </View>
              ) : null}
            </View>
          ) : (
            <EmptyState
              icon="calendar"
              title="暂无校历安排"
              actionLabel="智能导入行事历"
              onAction={() => setImportSheetOpen(true)}
            />
          )}
        </View>
      ) : (
        <View style={{ gap: spacing.md }}>
          <View style={styles.monthBar}>
            <Button
              title="上月"
              variant="secondary"
              size="sm"
              onPress={() => shiftWslhMonth(-1)}
            />
            <Text style={[typography.headline, { color: colors.text }]}>
              {wslhYear} 年 {wslhMonth} 月
            </Text>
            <Button
              title="下月"
              variant="secondary"
              size="sm"
              onPress={() => shiftWslhMonth(1)}
            />
          </View>

          {wslhScheduleQuery.isLoading ? (
            <SkeletonCard lines={3} />
          ) : wslhEvents.length > 0 ? (
            <View style={{ gap: spacing.lg }}>
              {upcomingWslhEvents.length > 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <SectionHeader title={`即将到来 · ${upcomingWslhEvents.length} 项`} />
                  <GroupedList variant="flat">
                    {upcomingWslhEvents.map((ev) => {
                      const rel = formatRelativeDayBadge(ev.date, todayIso, ev.endDate);
                      return (
                        <Row
                          key={ev.id || ev._id}
                          title={ev.title}
                          subtitle={
                            [rel, ev.description || ev.notes || ev.desc]
                              .filter(Boolean)
                              .join(' · ') || undefined
                          }
                          subtitleLines={1}
                          leading={
                            <Text
                              style={[
                                typography.caption1,
                                styles.leftCol,
                                { color: rel === '今天' || rel === '明天' ? colors.accent : colors.textMuted },
                              ]}>
                              {formatCompactMonthDay(ev.date)}
                            </Text>
                          }
                          trailing={
                            ev.type || ev.category ? (
                              <Pill
                                label={formatWslhScheduleType(ev.type || ev.category)}
                                tone="neutral"
                              />
                            ) : null
                          }
                          chevron
                          onPress={() => setSelectedWslhEvent(ev)}
                        />
                      );
                    })}
                  </GroupedList>
                </View>
              ) : null}

              {pastWslhEvents.length > 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <SectionHeader title={`已过安排 · ${pastWslhEvents.length} 项`} />
                  <GroupedList variant="flat">
                    {pastWslhEvents.map((ev) => (
                      <Row
                        key={ev.id || ev._id}
                        title={ev.title}
                        subtitle={ev.description || ev.notes || ev.desc || undefined}
                        subtitleLines={1}
                        leading={
                          <Text style={[typography.caption1, styles.leftCol, { color: colors.textDim }]}>
                            {formatCompactMonthDay(ev.date)}
                          </Text>
                        }
                        trailing={
                          ev.type || ev.category ? (
                            <Pill
                              label={formatWslhScheduleType(ev.type || ev.category)}
                              tone="neutral"
                            />
                          ) : null
                        }
                        chevron
                        onPress={() => setSelectedWslhEvent(ev)}
                      />
                    ))}
                  </GroupedList>
                </View>
              ) : null}
            </View>
          ) : (
            <EmptyState
              icon="calendar.badge.plus"
              title="本月暂无班务行事历"
              actionLabel="新增班务日程"
              onAction={openAddSheet}
            />
          )}
        </View>
      )}

      <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />

      {/* Add / Edit Timetable or Calendar Sheet */}
      <Sheet
        visible={formOpen}
        title={
          editingKind === 'timetable'
            ? editingId
              ? '编辑课表课节'
              : '新增课表课节'
            : editingId
              ? '编辑校历安排'
              : '新增校历安排'
        }
        onClose={() => setFormOpen(false)}>
        {editingKind === 'timetable' ? (
          <View style={{ gap: spacing.lg }}>
            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                星期
              </Text>
              <View style={styles.weekdayRow}>
                {WEEKDAY_ORDER.map((day) => {
                  const active = slotDay === day;
                  return (
                    <Pressable
                      key={day}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setSlotDay(day);
                      }}
                      style={[
                        styles.dayChip,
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
                        {formatWeekdayLabel(day)?.replace('周', '') || String(day)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.twoCol}>
              <View style={{ width: 96, gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  第几节
                </Text>
                <TextInput
                  value={slotPeriod}
                  onChangeText={setSlotPeriod}
                  keyboardType="number-pad"
                  placeholder="1"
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
              </View>
              <View style={{ flex: 1, gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  学科 / 课程名
                </Text>
                <TextInput
                  value={slotSubject}
                  onChangeText={setSlotSubject}
                  placeholder="例如：数学"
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
              </View>
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                班级
              </Text>
              <TextInput
                value={slotClass}
                onChangeText={setSlotClass}
                placeholder="例如：703班"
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
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                备课备注
              </Text>
              <TextInput
                value={slotNotes}
                onChangeText={setSlotNotes}
                placeholder="教学重点或随堂安排（可选）"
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
            </View>

            <Button
              title={savingForm ? '正在保存…' : editingId ? '保存修改' : '保存课节'}
              onPress={() => void handleSaveTimetable()}
              loading={savingForm}
              disabled={!slotSubject.trim() || savingForm}
              fullWidth
              size="lg"
            />
          </View>
        ) : (
          <View style={{ gap: spacing.lg }}>
            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                事项名称
              </Text>
              <TextInput
                value={calName}
                onChangeText={setCalName}
                placeholder="例如：期中数学教研复盘"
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
            </View>

            <View style={styles.twoCol}>
              <View style={{ flex: 1, gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  日期
                </Text>
                <TextInput
                  value={calDate}
                  onChangeText={setCalDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textDim}
                  keyboardType="numbers-and-punctuation"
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
              </View>
              <View style={{ flex: 1, gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  类型
                </Text>
                <TextInput
                  value={calType}
                  onChangeText={setCalType}
                  placeholder="教学安排 / 考试 / 活动"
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
              </View>
            </View>

            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                备注
              </Text>
              <TextInput
                value={calNotes}
                onChangeText={setCalNotes}
                placeholder="补充说明（可选）"
                placeholderTextColor={colors.textDim}
                multiline
                textAlignVertical="top"
                style={[
                  typography.body,
                  styles.textArea,
                  {
                    color: colors.text,
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              />
            </View>

            <Button
              title={savingForm ? '正在保存…' : editingId ? '保存修改' : '保存校历'}
              onPress={() => void handleSaveCalendar()}
              loading={savingForm}
              disabled={!calName.trim() || savingForm}
              fullWidth
              size="lg"
            />
          </View>
        )}
      </Sheet>

      {/* M110: Unified Timetable Lesson-Prep Card Sheet */}
      <Sheet
        visible={Boolean(selectedSlot)}
        title="本节备课卡"
        onClose={() => setSelectedSlot(null)}>
        {selectedSlot ? (
          <View style={{ gap: spacing.lg }}>
            <Card>
              <View style={{ gap: spacing.xs }}>
                <View style={styles.pillRow}>
                  <Pill label={formatWeekdayLabel(selectedSlot.day_of_week) || '课表'} tone="neutral" />
                  <Pill label={formatPeriodLabel(selectedSlot.period) || '课节'} tone="neutral" />
                  {selectedSlot.class_name ? (
                    <Pill label={selectedSlot.class_name} tone="accent" />
                  ) : null}
                  {selectedSlot.notes?.startsWith('[') ? (
                    <Pill label="本周临时调课" tone="accent" />
                  ) : null}
                </View>
                <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                  {selectedSlot.subject || '课程'}
                </Text>
                {selectedSlot.notes ? (
                  <Text style={[typography.body, { color: colors.textMuted }]}>
                    {selectedSlot.notes}
                  </Text>
                ) : (
                  <Text style={[typography.caption1, { color: colors.textDim }]}>
                    点下方快捷入口直接 AI 备课、全网找本节公开真题或开启课堂实录。
                  </Text>
                )}
              </View>
            </Card>

            <View style={{ gap: spacing.sm }}>
              <Button
                title={preppingSlot ? '提交后台备课中…' : 'AI 备本节课（教案 + 随堂小测）'}
                icon="sparkles"
                loading={preppingSlot}
                disabled={preppingSlot}
                onPress={() => {
                  const target = selectedSlot;
                  if (!target) return;
                  const prepPrompt = `请帮我为 ${formatWeekdayLabel(target.day_of_week)} ${formatPeriodLabel(target.period)} ${target.class_name || ''} ${target.subject || '本节课程'} 生成完整的 40 分钟课前教案与 3 题随堂小测（含参考答案）。${target.notes ? `备注：${target.notes}` : ''}`;
                  if (workspaceId) {
                    setPreppingSlot(true);
                    void triggerHeadlessJob({
                      workspaceId,
                      jobKind: 'lecture_plan',
                      title: `${target.class_name ? `${target.class_name} ` : ''}${target.subject || '本节课程'} 教案与随堂小测`,
                      prompt: prepPrompt,
                      className: target.class_name || undefined,
                      subject: target.subject || undefined,
                    })
                      .then(() => {
                        triggerSuccessHaptic();
                        setSelectedSlot(null);
                        showToast('已在后台生成教案与随堂小测，做好后在顶部横幅直接预览打印', 'success');
                      })
                      .catch(() => {
                        setSelectedSlot(null);
                        router.push({
                          pathname: '/chat',
                          params: { prompt: prepPrompt, autoSend: '1' },
                        } as unknown as Href);
                      })
                      .finally(() => setPreppingSlot(false));
                    return;
                  }
                  setSelectedSlot(null);
                  router.push({
                    pathname: '/chat',
                    params: {
                      prompt: prepPrompt,
                      autoSend: '1',
                    },
                  } as unknown as Href);
                }}
                fullWidth
                size="lg"
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const target = selectedSlot;
                  if (!target) return;
                  setSelectedSlot(null);
                  router.push({
                    pathname: '/chat',
                    params: {
                      prompt: `我想围绕 ${formatWeekdayLabel(target.day_of_week)} ${formatPeriodLabel(target.period)} ${target.class_name || ''} ${target.subject || '本节课程'} 讨论一下教学重难点和课堂导入设计。${target.notes ? `备注：${target.notes}` : ''}`,
                    },
                  } as unknown as Href);
                }}
                style={{ alignSelf: 'center', paddingVertical: 2 }}>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  或进入对话自定义备课思路 →
                </Text>
              </Pressable>
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Button
                    title="全网找本节真题"
                    icon="globe.asia.australia.fill"
                    variant="secondary"
                    onPress={() => {
                      const target = selectedSlot;
                      setSelectedSlot(null);
                      const topicHint = [target.subject || '', target.notes || '典型真题']
                        .map((x) => x.trim())
                        .filter(Boolean)
                        .join(' ');
                      router.push({
                        pathname: '/question-bank',
                        params: {
                          q: topicHint,
                          ...(target.subject ? { subject: target.subject } : {}),
                        },
                      } as unknown as Href);
                    }}
                    fullWidth
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="打开课堂实录"
                    icon="waveform"
                    variant="secondary"
                    onPress={() => {
                      const target = selectedSlot;
                      setSelectedSlot(null);
                      router.push({
                        pathname: '/classroom-live',
                        params: {
                          lessonTitle: `${target.class_name ? `${target.class_name} ` : ''}${target.subject || '本节课堂'}`,
                          autoStart: '1',
                        },
                      } as unknown as Href);
                    }}
                    fullWidth
                  />
                </View>
              </View>
              <Button
                title="仅调整本周（对调 / 代课 / 停课）"
                icon="calendar.badge.clock"
                variant="secondary"
                onPress={() => {
                  triggerSelectionHaptic();
                  setSelectedSlot(null);
                  setTempOverrideOpen(true);
                }}
                fullWidth
              />
              <Button
                title="修改固定周课表"
                icon="pencil"
                variant="secondary"
                onPress={() => openEditSlot(selectedSlot)}
                fullWidth
              />
              <Button
                title={deleteScheduleMutation.isPending ? '正在删除…' : '删除课节'}
                icon="trash"
                variant="destructive"
                loading={deleteScheduleMutation.isPending}
                onPress={() =>
                  confirmDeleteInput(selectedSlot.id, selectedSlot.subject || '该课节', () =>
                    setSelectedSlot(null),
                  )
                }
                fullWidth
              />
            </View>
          </View>
        ) : null}
      </Sheet>

      {/* Calendar Event Detail Sheet */}
      <Sheet
        visible={Boolean(selectedCalendar)}
        title="校历详情"
        onClose={() => setSelectedCalendar(null)}>
        {selectedCalendar ? (
          <View style={{ gap: spacing.lg }}>
            <Card>
              <View style={{ gap: spacing.xs }}>
                <Pill label={selectedCalendar.type || '校历安排'} tone="neutral" />
                <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                  {selectedCalendar.name}
                </Text>
                <Text style={[typography.subheadline, { color: colors.textMuted }]}>
                  {formatDateRange(selectedCalendar.date, selectedCalendar.end_date)}
                </Text>
                {selectedCalendar.notes ? (
                  <Text style={[typography.body, { color: colors.textMuted, marginTop: 4 }]}>
                    {selectedCalendar.notes}
                  </Text>
                ) : null}
              </View>
            </Card>

            <View style={{ gap: spacing.sm }}>
              <Button
                title="AI 协助拆解准备清单"
                icon="sparkles"
                onPress={() => {
                  const target = selectedCalendar;
                  setSelectedCalendar(null);
                  router.push({
                    pathname: '/chat',
                    params: {
                      prompt: `针对校历安排「${target.name}」（日期：${target.date || '待定'}），请帮我拆解老师需要提前准备的事项清单，并询问是否需要帮我直接创建任务。`,
                    },
                  } as unknown as Href);
                }}
                fullWidth
                size="lg"
              />
              <Button
                title="编辑校历"
                icon="pencil"
                variant="secondary"
                onPress={() => openEditCalendar(selectedCalendar)}
                fullWidth
              />
              <Button
                title={deleteScheduleMutation.isPending ? '正在删除…' : '删除校历'}
                icon="trash"
                variant="destructive"
                loading={deleteScheduleMutation.isPending}
                onPress={() =>
                  confirmDeleteInput(selectedCalendar.id, selectedCalendar.name, () =>
                    setSelectedCalendar(null),
                  )
                }
                fullWidth
              />
            </View>
          </View>
        ) : null}
      </Sheet>

      {/* Add Wslh Homeroom Schedule Sheet */}
      <Sheet visible={wslhFormOpen} title="新增班务行事历" onClose={() => setWslhFormOpen(false)}>
        <View style={{ gap: spacing.lg }}>
          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              事项标题
            </Text>
            <TextInput
              value={wslhTitle}
              onChangeText={setWslhTitle}
              placeholder="例如：班会课主题讨论 / 家长会筹备"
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
          </View>

          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              日期
            </Text>
            <TextInput
              value={wslhDate}
              onChangeText={setWslhDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.textDim}
              keyboardType="numbers-and-punctuation"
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
          </View>

          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              类型
            </Text>
            <View style={styles.weekdayRow}>
              {WSLH_SCHEDULE_TYPES.map((opt) => {
                const active = wslhType === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setWslhType(opt.value);
                    }}
                    style={[
                      styles.dayChip,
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
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: spacing.xs }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
              备注
            </Text>
            <TextInput
              value={wslhNotes}
              onChangeText={setWslhNotes}
              placeholder="补充说明（可选）"
              placeholderTextColor={colors.textDim}
              multiline
              textAlignVertical="top"
              style={[
                typography.body,
                styles.textArea,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
          </View>

          <Button
            title={addWslhScheduleMutation.isPending ? '保存中…' : '同步到万事留痕行事历'}
            loading={addWslhScheduleMutation.isPending}
            disabled={!wslhTitle.trim() || addWslhScheduleMutation.isPending}
            onPress={() => void handleSaveWslhSchedule()}
            fullWidth
            size="lg"
          />
        </View>
      </Sheet>

      {/* Wslh Event Detail Sheet */}
      <Sheet
        visible={Boolean(selectedWslhEvent)}
        title="班务日程详情"
        onClose={() => setSelectedWslhEvent(null)}>
        {selectedWslhEvent ? (
          <View style={{ gap: spacing.lg }}>
            <Card>
              <View style={{ gap: spacing.xs }}>
                <Pill
                  label={formatWslhScheduleType(selectedWslhEvent.type || selectedWslhEvent.category)}
                  tone="accent"
                />
                <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                  {selectedWslhEvent.title}
                </Text>
                <Text style={[typography.subheadline, { color: colors.textMuted }]}>
                  {formatDateRange(selectedWslhEvent.date, selectedWslhEvent.endDate)}
                </Text>
                {selectedWslhEvent.description || selectedWslhEvent.notes || selectedWslhEvent.desc ? (
                  <Text style={[typography.body, { color: colors.textMuted, marginTop: 4 }]}>
                    {selectedWslhEvent.description || selectedWslhEvent.notes || selectedWslhEvent.desc}
                  </Text>
                ) : null}
              </View>
            </Card>

            <Button
              title={deleteWslhScheduleMutation.isPending ? '删除中…' : '删除此班务日程'}
              icon="trash"
              variant="destructive"
              loading={deleteWslhScheduleMutation.isPending}
              onPress={() => confirmDeleteWslhEvent(selectedWslhEvent)}
              fullWidth
            />
          </View>
        ) : null}
      </Sheet>

      <ScheduleCoreDrawer visible={coreScheduleOpen} onClose={() => setCoreScheduleOpen(false)} />
      <ClassBellScheduleSheet
        visible={bellSheetOpen}
        onClose={() => setBellSheetOpen(false)}
        sampleClassName={displayTimetable[0]?.class_name || (wslh.linked ? wslh.activeClassName : undefined)}
        sampleSubject={displayTimetable[0]?.subject || undefined}
      />
      <TempScheduleOverrideSheet
        visible={tempOverrideOpen}
        onClose={() => setTempOverrideOpen(false)}
      />
      <CalendarImportSheet
        visible={importSheetOpen}
        workspaceId={workspaceId}
        initialSharedFile={sharedImportFile}
        onClose={() => {
          setImportSheetOpen(false);
          setSharedImportFile(null);
        }}
        onCommitted={() => {
          void query.refetch();
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  viewToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  viewToggleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 2,
    gap: 2,
  },
  viewTogglePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  leftCol: {
    width: 46,
    fontVariant: ['tabular-nums'],
  },
  weekdayRow: {
    flexDirection: 'row',
    gap: 6,
  },
  dayChip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  pillRow: {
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
  textArea: {
    minHeight: 84,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
