import { type Href, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  useWslhAttendanceQuery,
  useWslhDashboardQuery,
  useWslhDutyTodayQuery,
  useWslhRisksQuery,
  useWslhShopOverviewQuery,
} from '@/api/wslh/queries';
import { AccountSheet } from '@/components/AccountSheet';
import { HomeroomQuickCloseCard } from '@/components/HomeroomQuickCloseCard';
import { ObservationFormSheet } from '@/components/ObservationFormSheet';
import { TaskFormSheet } from '@/components/TaskFormSheet';
import { TeachingPrioritiesAndReflectionSheet } from '@/components/TeachingPrioritiesAndReflectionSheet';
import { WslhAttendanceSheet } from '@/components/WslhAttendanceSheet';
import { WslhBehaviorSheet } from '@/components/WslhBehaviorSheet';
import { WslhConnectSheet } from '@/components/WslhConnectSheet';
import { WslhDutySheet, WslhPeAttendanceSheet } from '@/components/WslhDutyAndPeSheets';
import {
  WslhClassReportSheet,
  WslhGrowthReportSheet,
} from '@/components/WslhGrowthAndReportSheets';
import { WslhHomeworkSheet } from '@/components/WslhHomeworkSheet';
import { WslhPraiseSheet, WslhShopAndScanSheet } from '@/components/WslhPraiseAndShopSheets';
import { WslhQuickNoteSheet } from '@/components/WslhQuickNoteSheet';
import {
  WslhCreateRiskSheet,
  WslhNoticeLibrarySheet,
} from '@/components/WslhRiskAndNoticeSheets';
import {
  WslhGradeAnalysisSheet,
  WslhSeatingSheet,
} from '@/components/WslhSeatingAndGradesSheets';
import { useOfflineHomeroomQueue } from '@/state/offlineQueue';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  DissolveOrb,
  FloatingAiBot,
  GroupedList,
  IconButton,
  MetaballQuickMenu,
  Pill,
  RollingNumber,
  Row,
  Screen,
  SectionHeader,
  SymbolIcon,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { getTodayIso } from '@/utils/date';

export default function HomeroomScreen() {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();
  const wslh = useWslhSession();
  const offlineQueue = useOfflineHomeroomQueue(wslh.linked);

  const todayIso = getTodayIso();
  const currentSlot: 'am' | 'pm' = new Date().getHours() < 12 ? 'am' : 'pm';

  const dashQuery = useWslhDashboardQuery(wslh.linked);
  const attQuery = useWslhAttendanceQuery(todayIso, currentSlot, wslh.linked);
  const dutyQuery = useWslhDutyTodayQuery(wslh.linked);
  const risksQuery = useWslhRisksQuery(wslh.linked);
  const shopQuery = useWslhShopOverviewQuery(wslh.linked);

  const [accountOpen, setAccountOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [tabFocused, setTabFocused] = useState(true);

  useFocusEffect(
    useCallback(() => {
      setTabFocused(true);
      return () => setTabFocused(false);
    }, []),
  );

  // Top 6 + Tier 1 Native Wslh Sheets
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [behaviorOpen, setBehaviorOpen] = useState(false);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [homeworkOpen, setHomeworkOpen] = useState(false);
  const [seatingOpen, setSeatingOpen] = useState(false);
  const [gradesOpen, setGradesOpen] = useState(false);
  const [dutyOpen, setDutyOpen] = useState(false);
  const [peOpen, setPeOpen] = useState(false);
  const [praiseOpen, setPraiseOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopInitialTab, setShopInitialTab] = useState<'orders' | 'products' | 'scan'>('orders');
  const [noticeLibOpen, setNoticeLibOpen] = useState(false);
  const [createRiskOpen, setCreateRiskOpen] = useState(false);
  const [growthReportOpen, setGrowthReportOpen] = useState(false);
  const [classReportOpen, setClassReportOpen] = useState(false);

  // Pure EduPi quick capture sheets (when unlinked)
  const [obsOpen, setObsOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [teachingNotesOpen, setTeachingNotesOpen] = useState(false);

  const attendanceSubmitted = useMemo(
    () => (Array.isArray(attQuery.data) ? attQuery.data : []).some((r) => r.submitted === true),
    [attQuery.data],
  );
  const activeRisksCount = useMemo(
    () => (risksQuery.data ?? []).filter((r) => r.status !== 'closed').length,
    [risksQuery.data],
  );
  const dutyStatusLabel = useMemo(() => {
    if (!dutyQuery.data?.configured) return '未排班';
    if (dutyQuery.data.todayLog?.result === 'qualified') return '已验收';
    if (dutyQuery.data.todayLog?.result === 'rework') return '待返工';
    return '待验收';
  }, [dutyQuery.data]);

  const handleRefresh = () => {
    if (!wslh.linked) return;
    void Promise.all([
      dashQuery.refetch(),
      attQuery.refetch(),
      dutyQuery.refetch(),
      risksQuery.refetch(),
      shopQuery.refetch(),
    ]);
  };

  return (
    <View style={styles.root}>
      <Screen
        title="班务"
        eyebrow={
          wslh.linked
            ? `${wslh.activeClassName || '当前班级'} · 14 项原生班务实时同步小程序`
            : '课堂速记与班主任高频台'
        }
        background="plain"
        refreshing={
          dashQuery.isRefetching ||
          attQuery.isRefetching ||
          dutyQuery.isRefetching ||
          shopQuery.isRefetching
        }
        onRefresh={handleRefresh}
        headerRight={
          <>
            <IconButton
              icon="calendar"
              accessibilityLabel="查看日程与课表"
              variant="ghost"
              size={34}
              onPress={() => router.push('/schedule' as Href)}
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
          <View style={{ gap: spacing.lg }}>
            {/* Top Context Pill + Class Switcher + LeiBox Metaball Quick Menu */}
            <View style={{ gap: spacing.md }}>
              <View style={styles.topRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    setConnectOpen(true);
                  }}
                  style={[
                    styles.classPill,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <View style={[styles.liveDot, { backgroundColor: colors.accent }]} />
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    {wslh.activeClassName || '切换班级'}
                  </Text>
                  <SymbolIcon name="chevron.down" size={10} color={colors.textDim} />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/schedule' as Href)}
                  style={[
                    styles.classPill,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <SymbolIcon name="calendar" size={12} color={colors.textMuted} />
                  <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '500' }]}>
                    课表与行事历
                  </Text>
                </Pressable>
              </View>

              {/* LeiBox Metaball Droplet Quick Menu */}
              <MetaballQuickMenu
                triggerLabel="课堂速记"
                actions={[
                  {
                    id: 'att',
                    label: '考勤点名',
                    icon: 'checkmark.circle',
                    accent: !attendanceSubmitted,
                    onPress: () => setAttendanceOpen(true),
                  },
                  {
                    id: 'beh',
                    label: '记行为分',
                    icon: 'star.circle',
                    onPress: () => setBehaviorOpen(true),
                  },
                  {
                    id: 'note',
                    label: '拍照/录音',
                    icon: 'mic.badge.plus',
                    onPress: () => setQuickNoteOpen(true),
                  },
                  {
                    id: 'scan',
                    label: '码记分',
                    icon: 'qrcode.viewfinder',
                    onPress: () => {
                      setShopInitialTab('scan');
                      setShopOpen(true);
                    },
                  },
                  {
                    id: 'batch-ai',
                    label: '一句话批量记',
                    icon: 'sparkles',
                    onPress: () =>
                      router.push({
                        pathname: '/chat',
                        params: {
                          prompt:
                            '我要一次性记录多条班务（如加减分、表扬、留痕、待跟进或调座），请先等我输入或语音口述，再把每件事拆成独立的确认卡片给我一键批量写入：',
                        },
                      } as unknown as Href),
                  },
                ]}
              />

              {/* Morning 30s / Dismissal 60s Quick-Close Card */}
              {offlineQueue.count > 0 ? (
                <Card variant="tinted">
                  <View style={styles.offlineBanner}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                        有 {offlineQueue.count} 条弱网班务待补传
                      </Text>
                      <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                        {offlineQueue.items[0]?.label || '联网后将自动幂等同步至万事留痕'}
                      </Text>
                    </View>
                    <Button
                      title={offlineQueue.syncing ? '同步中…' : '立即补传'}
                      size="sm"
                      loading={offlineQueue.syncing}
                      onPress={() => {
                        void offlineQueue.flushNow().then((res) => {
                          if (res.synced > 0) {
                            triggerSuccessHaptic();
                            showToast(`已成功补传 ${res.synced} 条离线班务`, 'success');
                          } else {
                            showToast('网络仍不稳定，稍后会自动重试', 'warning');
                          }
                        });
                      }}
                    />
                  </View>
                </Card>
              ) : null}

              <HomeroomQuickCloseCard
                onOpenAttendance={() => setAttendanceOpen(true)}
                onOpenHomework={() => setHomeworkOpen(true)}
                onOpenDuty={() => setDutyOpen(true)}
                onOpenWorkspaceHomeroom={() => router.push('/(tabs)/tasks' as Href)}
                onOpenAiPrompt={(prompt) =>
                  router.push({ pathname: '/chat', params: { prompt } } as unknown as Href)
                }
              />

              {/* Compact Live Status Strip */}
              <View
                style={[
                  styles.metricRow,
                  { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
                ]}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setAttendanceOpen(true)}
                  style={styles.metricCell}>
                  <RollingNumber
                    value={dashQuery.data?.absentToday ?? 0}
                    lineHeight={24}
                    style={{
                      ...typography.title2,
                      color: (dashQuery.data?.absentToday ?? 0) > 0 ? colors.accent : colors.text,
                      fontWeight: '700',
                    }}
                  />
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>今日缺勤</Text>
                </Pressable>
                <View style={[styles.divider, { backgroundColor: colors.separator }]} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/(tabs)/tasks' as Href)}
                  style={styles.metricCell}>
                  <RollingNumber
                    value={(dashQuery.data?.openFollowups ?? 0) + activeRisksCount}
                    lineHeight={24}
                    style={{
                      ...typography.title2,
                      color: activeRisksCount > 0 ? colors.accent : colors.text,
                      fontWeight: '700',
                    }}
                  />
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>风险与跟进</Text>
                </Pressable>
                <View style={[styles.divider, { backgroundColor: colors.separator }]} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setShopInitialTab('orders');
                    setShopOpen(true);
                  }}
                  style={styles.metricCell}>
                  <RollingNumber
                    value={shopQuery.data?.pendingOrders ?? 0}
                    lineHeight={24}
                    style={{
                      ...typography.title2,
                      color: (shopQuery.data?.pendingOrders ?? 0) > 0 ? colors.accent : colors.text,
                      fontWeight: '700',
                    }}
                  />
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>待核销奖品</Text>
                </Pressable>
              </View>
            </View>

            {/* Group 1: Daily Core */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="每日高频" />
              <GroupedList variant="flat">
                <Row
                  title="考勤点名"
                  subtitle={`${currentSlot === 'am' ? '上午' : '下午'}时段快速标记出勤、迟到、请假与缺勤`}
                  icon="checkmark.circle"
                  iconTone={attendanceSubmitted ? 'neutral' : 'accent'}
                  trailing={
                    <Pill
                      label={attendanceSubmitted ? '已打卡' : '待打卡'}
                      tone={attendanceSubmitted ? 'neutral' : 'accent'}
                      dot={!attendanceSubmitted}
                    />
                  }
                  chevron
                  onPress={() => setAttendanceOpen(true)}
                />
                <Row
                  title="行为积分"
                  subtitle="多选学生快速加扣分、撤销流水与班级积分排行"
                  icon="star.circle"
                  iconTone="accent"
                  chevron
                  onPress={() => setBehaviorOpen(true)}
                />
                <Row
                  title="随手留痕与原生录音"
                  subtitle="图文动态同步、m4a 谈话录音上传与语音转写"
                  icon="mic.badge.plus"
                  chevron
                  onPress={() => setQuickNoteOpen(true)}
                />
                <Row
                  title="作业登记"
                  subtitle="按学生登记已交/未交/补交/优秀，并一键同步行为分"
                  icon="book.closed"
                  chevron
                  onPress={() => setHomeworkOpen(true)}
                />
              </GroupedList>
            </View>

            {/* Group 2: Class Operations & Growth (Newly Native Tier 1!) */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="班级运转与激励" />
              <GroupedList variant="flat">
                <Row
                  title="值日轮值表"
                  subtitle="查看今日值日生、验收合格或返工及两周排班"
                  icon="checklist"
                  trailing={
                    <Pill
                      label={dutyStatusLabel}
                      tone={dutyStatusLabel === '待验收' ? 'accent' : 'neutral'}
                    />
                  }
                  chevron
                  onPress={() => setDutyOpen(true)}
                />
                <Row
                  title="体育考勤"
                  subtitle="体育课出勤/见习/请假登记与学期达标预警"
                  icon="figure.run"
                  chevron
                  onPress={() => setPeOpen(true)}
                />
                <Row
                  title="成长表扬"
                  subtitle="记录 7 大维度闪光事迹，自动归入学期成长档案"
                  icon="rosette"
                  chevron
                  onPress={() => setPraiseOpen(true)}
                />
                <Row
                  title="积分商城与码记分"
                  subtitle="核销学生兑换订单、上架奖品与积分码秒级加扣分"
                  icon="gift"
                  trailing={
                    (shopQuery.data?.pendingOrders ?? 0) > 0 ? (
                      <Pill label={`${shopQuery.data?.pendingOrders} 待核销`} tone="accent" dot />
                    ) : null
                  }
                  chevron
                  onPress={() => {
                    setShopInitialTab('orders');
                    setShopOpen(true);
                  }}
                />
                <Row
                  title="智能座位表"
                  subtitle="教室网格俯瞰，轻点两名同学实时互换座位"
                  icon="rectangle.grid.3x2"
                  chevron
                  onPress={() => setSeatingOpen(true)}
                />
                <Row
                  title="成绩分析看板"
                  subtitle="历次考试班级均分、分数段分布与学科排名"
                  icon="chart.bar.xaxis"
                  chevron
                  onPress={() => setGradesOpen(true)}
                />
                <Row
                  title="学期成长档案"
                  subtitle="原生逐生审阅评语、修订亮点建议、批量确认与发布"
                  icon="doc.richtext"
                  iconTone="accent"
                  chevron
                  onPress={() => setGrowthReportOpen(true)}
                />
                <Row
                  title="班级发展报告"
                  subtitle="查阅班级阶段诊断报告，一键复制或转发家长会材料"
                  icon="doc.text.magnifyingglass"
                  chevron
                  onPress={() => setClassReportOpen(true)}
                />
              </GroupedList>
            </View>

            {/* Group 3: Home-School & Schedule */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="家校与应急" />
              <GroupedList variant="flat">
                <Row
                  title="通知模板库"
                  subtitle="编辑常用家长通知模板，一键发布通知确认或材料收集"
                  icon="bell"
                  chevron
                  onPress={() => setNoticeLibOpen(true)}
                />
                <Row
                  title="登记风险台账"
                  subtitle="记录学生情绪、安全或家校异常并持续跟进留痕"
                  icon="exclamationmark.shield"
                  iconTone="accent"
                  chevron
                  onPress={() => setCreateRiskOpen(true)}
                />
                <Row
                  title="本周教学重点与课后 30 秒反思"
                  subtitle="下课随手复盘进度与掌握度，自动同步给下节 L4 备课"
                  icon="flag.fill"
                  chevron
                  onPress={() => setTeachingNotesOpen(true)}
                />
                <Row
                  title="周课表、校历与班务行事历"
                  subtitle="合并管理教学周课表、校历安排与班级行事历"
                  icon="calendar"
                  chevron
                  onPress={() => router.push('/schedule' as Href)}
                />
              </GroupedList>
            </View>
          </View>
        ) : (
          <View style={{ gap: spacing.lg }}>
            <Card variant="tinted">
              <View style={styles.unlinkedCard}>
                <DissolveOrb state="idle" size={88} dots={64} interactive paused={!tabFocused} />
                <Text style={[typography.title3, { color: colors.text, textAlign: 'center' }]}>
                  连接万事留痕，解锁全套原生班务台
                </Text>
                <Text
                  style={[
                    typography.footnote,
                    { color: colors.textMuted, textAlign: 'center', maxWidth: 290 },
                  ]}>
                  绑定后与微信小程序实时共享名册、考勤、积分、作业、值日、体考、座位表、成绩与风险台账。
                </Text>
                <Button
                  title="立即绑定万事留痕"
                  icon="link"
                  onPress={() => setConnectOpen(true)}
                  fullWidth
                />
              </View>
            </Card>

            <View style={{ gap: spacing.xs }}>
              <SectionHeader title="EduPi 快捷记录" />
              <GroupedList variant="flat">
                <Row
                  title="记一条学生观察"
                  subtitle="写入云端学生档案与 3 模式关系图谱"
                  icon="note.text.badge.plus"
                  iconTone="accent"
                  chevron
                  onPress={() => setObsOpen(true)}
                />
                <Row
                  title="新建教学任务"
                  subtitle="同步至工作区与桌面端待办"
                  icon="plus.circle"
                  chevron
                  onPress={() => setTaskOpen(true)}
                />
                <Row
                  title="查看周课表与校历"
                  subtitle="管理课程安排与校历节点"
                  icon="calendar"
                  chevron
                  onPress={() => router.push('/schedule' as Href)}
                />
              </GroupedList>
            </View>
          </View>
        )}

        <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
        <WslhConnectSheet visible={connectOpen} onClose={() => setConnectOpen(false)} />

        <WslhAttendanceSheet visible={attendanceOpen} onClose={() => setAttendanceOpen(false)} />
        <WslhBehaviorSheet visible={behaviorOpen} onClose={() => setBehaviorOpen(false)} />
        <WslhQuickNoteSheet visible={quickNoteOpen} onClose={() => setQuickNoteOpen(false)} />
        <WslhHomeworkSheet visible={homeworkOpen} onClose={() => setHomeworkOpen(false)} />
        <WslhSeatingSheet visible={seatingOpen} onClose={() => setSeatingOpen(false)} />
        <WslhGradeAnalysisSheet visible={gradesOpen} onClose={() => setGradesOpen(false)} />
        <WslhDutySheet visible={dutyOpen} onClose={() => setDutyOpen(false)} />
        <WslhPeAttendanceSheet visible={peOpen} onClose={() => setPeOpen(false)} />
        <WslhPraiseSheet visible={praiseOpen} onClose={() => setPraiseOpen(false)} />
        <WslhShopAndScanSheet
          visible={shopOpen}
          initialTab={shopInitialTab}
          onClose={() => setShopOpen(false)}
        />
        <WslhNoticeLibrarySheet visible={noticeLibOpen} onClose={() => setNoticeLibOpen(false)} />
        <WslhCreateRiskSheet visible={createRiskOpen} onClose={() => setCreateRiskOpen(false)} />
        <WslhGrowthReportSheet
          visible={growthReportOpen}
          onClose={() => setGrowthReportOpen(false)}
        />
        <WslhClassReportSheet
          visible={classReportOpen}
          onClose={() => setClassReportOpen(false)}
        />

        <ObservationFormSheet visible={obsOpen} onClose={() => setObsOpen(false)} />
        <TaskFormSheet visible={taskOpen} onClose={() => setTaskOpen(false)} />
        <TeachingPrioritiesAndReflectionSheet
          visible={teachingNotesOpen}
          initialTab="reflections"
          onClose={() => setTeachingNotesOpen(false)}
        />
      </Screen>

      <FloatingAiBot onPress={() => router.push('/chat' as Href)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  classPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 11,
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
  unlinkedCard: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
