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
import {
  type ClassRoleCapabilities,
  type ClassRoleConfig,
  formatClassRoleBadge,
} from '@/state/classRole';
import { useWslhSession } from '@/state/wslhSession';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  SymbolIcon,
  TransferGlowOverlay,
  triggerErrorHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard, formatHomeworkMissingGroupNotice } from '@/utils/copyTemplates';
import { getTodayIso } from '@/utils/date';

type CloseMode = 'morning' | 'dismissal';

interface HomeroomQuickCloseCardProps {
  roleConfig: ClassRoleConfig;
  capabilities: ClassRoleCapabilities;
  onOpenRolePicker: () => void;
  onOpenAttendance: () => void;
  onOpenHomework: () => void;
  onOpenDuty: () => void;
  onOpenBehavior: () => void;
  onOpenQuickNote: () => void;
  onOpenTeachingNotes: () => void;
  onOpenWorkspaceHomeroom: () => void;
  onOpenAiPrompt: (prompt: string) => void;
}

export function HomeroomQuickCloseCard({
  roleConfig,
  capabilities,
  onOpenRolePicker,
  onOpenAttendance,
  onOpenHomework,
  onOpenDuty,
  onOpenBehavior,
  onOpenQuickNote,
  onOpenTeachingNotes,
  onOpenWorkspaceHomeroom,
  onOpenAiPrompt,
}: HomeroomQuickCloseCardProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const wslh = useWslhSession();

  const todayIso = getTodayIso();
  const currentSlot: 'am' | 'pm' = new Date().getHours() < 12 ? 'am' : 'pm';
  const [mode, setMode] = useState<CloseMode>(() =>
    new Date().getHours() < 13 ? 'morning' : 'dismissal',
  );
  const [glow, setGlow] = useState(false);

  const canManageHomeroom = capabilities.canManageHomeroom;
  const canTeachSubject = capabilities.canTeachSubject;
  const subjectLabel = roleConfig.subjectLabel?.trim() || '本学科';
  const roleBadge = formatClassRoleBadge(roleConfig);

  const dashQuery = useWslhDashboardQuery(wslh.linked && canManageHomeroom);
  const studentsQuery = useWslhStudentsQuery(wslh.linked && canManageHomeroom);
  const attSlot: 'am' | 'pm' = mode === 'morning' ? 'am' : currentSlot;
  const slotAttQuery = useWslhAttendanceQuery(
    todayIso,
    attSlot,
    wslh.linked && canManageHomeroom,
  );
  const dutyQuery = useWslhDutyTodayQuery(wslh.linked && canManageHomeroom);
  const homeworkQuery = useWslhHomeworkListQuery(wslh.linked && canTeachSubject);
  const risksQuery = useWslhRisksQuery(wslh.linked && canManageHomeroom);

  const submitAttMutation = useWslhSubmitAttendanceMutation();
  const markDutyMutation = useWslhMarkDutyCompleteMutation();

  const students = useMemo(
    () => (Array.isArray(studentsQuery.data) ? studentsQuery.data : []),
    [studentsQuery.data],
  );
  const attSubmitted = useMemo(
    () => (Array.isArray(slotAttQuery.data) ? slotAttQuery.data : []).some((r) => r.submitted === true),
    [slotAttQuery.data],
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
    if (submitAttMutation.isPending) return;
    let roster = students;
    if (roster.length === 0) {
      const refetched = await studentsQuery.refetch();
      roster = Array.isArray(refetched.data) ? refetched.data : [];
    }
    if (roster.length === 0) {
      onOpenAttendance();
      return;
    }
    const statusMap: Record<string, WslhAttendanceStatus> = {};
    for (const st of roster) {
      const sid = st._id || st.id || '';
      if (sid) statusMap[sid] = 'present';
    }
    try {
      await submitAttMutation.mutateAsync({
        date: todayIso,
        slot: attSlot,
        statusMap,
      });
      triggerFlash();
      triggerSuccessHaptic();
      showToast(`${attSlot === 'am' ? '上午' : '下午'}全员出勤已归档并同步小程序`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '一键全勤失败，请重试', 'error');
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
      showToast('今日值日已验收合格并同步小程序', 'success');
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

  // === Mode A: Supervision / Study Hall Only (neither homeroom nor subject teacher) ===
  if (!canManageHomeroom && !canTeachSubject) {
    return (
      <Card variant="soft" padding="md">
        <View style={{ gap: spacing.sm }}>
          <View style={styles.headerRow}>
            <View style={styles.titleRow}>
              <SymbolIcon name="eye.fill" size={14} color={colors.accent} />
              <Text style={[typography.headline, { color: colors.text }]}>看班与自习值守</Text>
            </View>
            <Pressable hitSlop={8} onPress={onOpenRolePicker}>
              <Pill label={`${roleBadge} · 切换`} tone="neutral" />
            </Pressable>
          </View>
          <Text style={[typography.caption1, { color: colors.textMuted }]}>
            已跳过早读/放学考勤与教案备课，仅保留课堂纪律加减分与突发留痕。
          </Text>
          <View style={styles.btnPair}>
            <Button title="记行为分" size="sm" variant="accent" onPress={onOpenBehavior} style={{ flex: 1 }} />
            <Button title="随手留痕" size="sm" variant="secondary" onPress={onOpenQuickNote} style={{ flex: 1 }} />
          </View>
        </View>
      </Card>
    );
  }

  // === Mode B: Subject Teacher Only (NO morning/dismissal homeroom card!) ===
  if (!canManageHomeroom && canTeachSubject) {
    return (
      <Card variant="tinted" padding="md" style={{ position: 'relative' }}>
        <View style={{ gap: spacing.sm }}>
          <View style={styles.headerRow}>
            <View style={styles.titleRow}>
              <SymbolIcon name="book.closed.fill" size={15} color={colors.accent} />
              <Text style={[typography.headline, { color: colors.text }]}>
                {subjectLabel}课堂 3 步闭环
              </Text>
            </View>
            <Pressable hitSlop={8} onPress={onOpenRolePicker}>
              <Pill label={roleBadge} tone="accent" />
            </Pressable>
          </View>
          <Text style={[typography.caption1, { color: colors.textMuted }]}>
            非班主任身份，已自动隐藏早读点名与值日验收，聚焦课前备课、课堂速记与作业反馈。
          </Text>

          <View style={{ gap: spacing.xs }}>
            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon name="sparkles" size={15} color={colors.accent} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  1. 课前备课与错题切入
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  结合{wslh.activeClassName || '本班'}学情生成 40 分钟教案与分层小测
                </Text>
              </View>
              <Button
                title="AI 备课"
                size="sm"
                variant="accent"
                onPress={() =>
                  onOpenAiPrompt(
                    `我是${wslh.activeClassName || '当前班级'}的${subjectLabel}科任老师，请结合本班近期作业错因与学情观察，帮我准备下一节${subjectLabel}课的 40 分钟教案与 3 道随堂检测题（含答案）。`,
                  )
                }
              />
            </View>

            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon name="star.circle" size={15} color={colors.textMuted} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  2. 课中速记与课堂积分
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  网格选人秒级加减分，或拍照/语音留痕
                </Text>
              </View>
              <View style={styles.btnPair}>
                <Button title="记分" size="sm" variant="secondary" onPress={onOpenBehavior} />
                <Button title="留痕" size="sm" variant="secondary" onPress={onOpenQuickNote} />
              </View>
            </View>

            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon name="doc.text.magnifyingglass" size={15} color={colors.textMuted} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text numberOfLines={1} style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  3. 课后作业与 30 秒反思
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {latestHomework
                    ? `最近：${latestHomework.title}（${latestMissingNames.length > 0 ? `${latestMissingNames.length}人未交` : '已收齐'}）`
                    : '卡片网格一键登记作业，自动保存'}
                </Text>
              </View>
              <View style={styles.btnPair}>
                <Button title="记作业" size="sm" variant="secondary" onPress={onOpenHomework} />
                <Button title="反思" size="sm" variant="secondary" onPress={onOpenTeachingNotes} />
              </View>
            </View>
          </View>
        </View>
      </Card>
    );
  }

  // === Mode C: Homeroom Teacher (Homeroom + Subject OR Homeroom Only) ===
  const totalSteps =
    mode === 'morning' ? (canTeachSubject ? 3 : 2) : canTeachSubject ? 3 : 2;
  const completedSteps =
    mode === 'morning'
      ? (attSubmitted ? 1 : 0) +
        (canTeachSubject && latestHomework && latestMissingNames.length === 0 ? 1 : 0) +
        (activeRisksCount === 0 && openFollowups === 0 ? 1 : 0)
      : (dutyDone || !dutyConfigured ? 1 : 0) +
        (pendingNoticeAndColl === 0 ? 1 : 0) +
        (canTeachSubject && activeRisksCount === 0 && openFollowups === 0 ? 1 : 0);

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
            label={
              completedSteps >= totalSteps
                ? '本时段已全部收口'
                : `进度 ${completedSteps} / ${totalSteps}`
            }
            tone={completedSteps >= totalSteps ? 'neutral' : 'accent'}
            dot={completedSteps < totalSteps}
          />
          <Text style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
            {canTeachSubject
              ? mode === 'morning'
                ? '原地完成考勤、作业与今日重点'
                : '离校前核对值日、通知与明日备课'
              : mode === 'morning'
                ? '纯班主任模式 · 聚焦考勤与重点跟进'
                : '纯班主任模式 · 聚焦值日与家校通知'}
          </Text>
        </View>

        {mode === 'morning' ? (
          <View style={{ gap: spacing.xs }}>
            {/* Step 1: Attendance (respects exact slot!) */}
            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon
                name={attSubmitted ? 'checkmark.circle.fill' : 'circle'}
                size={16}
                color={attSubmitted ? colors.accent : colors.textDim}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  1. {attSlot === 'am' ? '上午' : '下午'}考勤点名
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {attSubmitted
                    ? `今日${attSlot === 'am' ? '上午' : '下午'}考勤已归档同步`
                    : `共 ${students.length} 人待打卡`}
                </Text>
              </View>
              {attSubmitted ? (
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

            {/* Step 2: Latest Homework (ONLY when also teaching a subject in this class!) */}
            {canTeachSubject ? (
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
                  color={latestMissingNames.length > 0 ? colors.accent : colors.textDim}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={1} style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                    2. {subjectLabel}作业{latestHomework ? ` · ${latestHomework.title}` : ''}
                  </Text>
                  <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                    {!latestHomework
                      ? '暂无近期登记记录'
                      : latestMissingNames.length > 0
                        ? `${latestMissingNames.length} 人未交：${latestMissingNames.slice(0, 3).join('、')}`
                        : '最近一次作业已全员收齐'}
                  </Text>
                </View>
                <View style={styles.btnPair}>
                  {latestHomework && latestMissingNames.length > 0 ? (
                    <Button
                      title="复制催交"
                      size="sm"
                      variant="secondary"
                      onPress={() => void handleCopyMissingHomework()}
                    />
                  ) : null}
                  <Button title="登记" size="sm" variant="secondary" onPress={onOpenHomework} />
                </View>
              </View>
            ) : null}

            {/* Final Morning Step: Risks & Morning AI Brief */}
            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon
                name={activeRisksCount + openFollowups > 0 ? 'exclamationmark.shield' : 'sparkles'}
                size={16}
                color={activeRisksCount + openFollowups > 0 ? colors.accent : colors.textDim}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  {canTeachSubject ? '3.' : '2.'} 今日重点关注
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {activeRisksCount + openFollowups > 0
                    ? `活跃风险 ${activeRisksCount} · 待跟进 ${openFollowups}`
                    : '暂无高风险异常，可一键生成早读摘要'}
                </Text>
              </View>
              <Button
                title="早读简报"
                size="sm"
                variant="secondary"
                onPress={() =>
                  onOpenAiPrompt(
                    canTeachSubject
                      ? '请结合今日考勤、近期作业缺交、活跃风险台账、班务脉搏和我的今日课表，给我一份 1 分钟能看完的「早读重点关注清单」。'
                      : '我是纯班主任（不任教本班学科），请仅结合今日考勤、活跃风险台账、待跟进学生与通知收集情况，给我一份 1 分钟能看完的「早读班务重点清单」。',
                  )
                }
              />
            </View>
          </View>
        ) : (
          <View style={{ gap: spacing.xs }}>
            {/* Step 1: Duty Check */}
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
                  {!dutyConfigured
                    ? '尚未配置值日轮值表'
                    : dutyDone
                      ? '今日值日已验收合格'
                      : `${dutyQuery.data?.todayGroup?.name || dutyQuery.data?.todayDuty?.groupName || '今日值日组'}待验收`}
                </Text>
              </View>
              {!dutyConfigured || dutyDone ? (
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

            {/* Step 2: Notices & Collections */}
            <View
              style={[
                styles.stepRow,
                { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
              ]}>
              <SymbolIcon
                name={pendingNoticeAndColl === 0 ? 'checkmark.circle.fill' : 'megaphone'}
                size={16}
                color={pendingNoticeAndColl > 0 ? colors.accent : colors.textDim}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                  2. 通知确认与材料收集
                </Text>
                <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                  {pendingNoticeAndColl > 0
                    ? `尚有 ${pendingNoticeAndColl} 项待家长确认或提交`
                    : '今日家长通知与材料已收齐'}
                </Text>
              </View>
              <Button
                title="查看"
                size="sm"
                variant="secondary"
                onPress={onOpenWorkspaceHomeroom}
              />
            </View>

            {/* Step 3: Wrap-up & Next-Day Prep (only mentions lesson prep if teaching a subject!) */}
            {canTeachSubject ? (
              <View
                style={[
                  styles.stepRow,
                  { backgroundColor: colors.surface, borderColor: colors.separator, borderRadius: radii.md },
                ]}>
                <SymbolIcon name="sparkles" size={16} color={colors.accent} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                    3. 放学复盘与明日{subjectLabel}备课
                  </Text>
                  <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
                    汇总今日班情并顺手准备明日首节教案草稿
                  </Text>
                </View>
                <Button
                  title="一键收口"
                  size="sm"
                  variant="secondary"
                  onPress={() =>
                    onOpenAiPrompt(
                      `请结合今日考勤、值日、作业、体考与学生积分情况，帮我做一份放学前 1 分钟班情复盘，并顺便给明天第一节${subjectLabel}课准备好简明教案与 3 道随堂测（含答案）。`,
                    )
                  }
                />
              </View>
            ) : null}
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
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  btnPair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
