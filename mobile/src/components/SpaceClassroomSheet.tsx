import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import {
  computeCoreClassroom,
  publishCoreClassroom,
  readClassroomObject,
  restoreCoreClassroom,
  saveCoreClassroom,
  type ClassroomDomain,
  type ClassroomObjectDetail,
  type CoreClassroomComputeResponse,
} from '@/api';
import { useClassroomObjectsQuery, useDashboardQuery } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  ListFoldFooter,
  Pill,
  RollingNumber,
  Row,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';
import { copyTextToClipboard } from '@/utils/copyTemplates';

interface SpaceClassroomSheetProps {
  visible: boolean;
  onClose: () => void;
}

const DOMAIN_LABEL: Record<ClassroomDomain, string> = {
  grades: '成绩方案',
  seating: '座位表',
  duty: '值日安排',
};

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function toNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function formatReadableValue(v: unknown): string {
  if (v == null) return '—';
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) {
    return v
      .map((item) => {
        if (typeof item === 'string' || typeof item === 'number') return String(item);
        const rec = asRecord(item);
        return String(rec.name || rec.student || rec.title || rec.label || '');
      })
      .filter(Boolean)
      .join('、');
  }
  const rec = asRecord(v);
  return Object.entries(rec)
    .slice(0, 4)
    .map(([k, val]) => `${k}: ${String(val)}`)
    .join(' · ');
}

function ClassroomDetailContent({
  detail,
  onCopySummary,
}: {
  detail: ClassroomObjectDetail;
  onCopySummary: (text: string) => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const res = useMemo(() => asRecord(detail.result), [detail.result]);
  const summaryText =
    typeof res.summary === 'string'
      ? res.summary
      : typeof res.overview === 'string'
        ? res.overview
        : typeof res.note === 'string'
          ? res.note
          : '';

  // Domain 1: Grades
  if (detail.domain === 'grades') {
    const stats = asRecord(res.stats || res.metrics || res);
    const avg = toNum(stats.average ?? stats.avg ?? stats.mean);
    const maxScore = toNum(stats.highest ?? stats.max);
    const passRate = toNum(stats.pass_rate ?? stats.passRate);
    const rows = asArray(res.rows || res.students || res.scores || res.ranking)
      .map((item) => asRecord(item))
      .filter((r) => r.name || r.student_name || r.student);

    const buildCopyText = () => {
      const lines = [
        `【${String(detail.input?.title || '成绩分析方案')}】`,
        avg !== null ? `班级均分：${avg.toFixed(1)}` : null,
        maxScore !== null ? `最高分：${maxScore}` : null,
        passRate !== null
          ? `及格率：${Math.round(passRate <= 1 ? passRate * 100 : passRate)}%`
          : null,
        summaryText || null,
      ].filter(Boolean);
      return lines.join('\n');
    };

    return (
      <View style={{ gap: spacing.md }}>
        {(avg !== null || maxScore !== null || passRate !== null) ? (
          <View
            style={[
              styles.metricRow,
              { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
            ]}>
            <View style={styles.metricCell}>
              <RollingNumber
                value={avg !== null ? Math.round(avg) : 0}
                lineHeight={24}
                style={{ ...typography.title3, color: colors.text, fontWeight: '700' }}
              />
              <Text style={[typography.caption1, { color: colors.textMuted }]}>均分</Text>
            </View>
            <View style={[styles.divider, { backgroundColor: colors.separator }]} />
            <View style={styles.metricCell}>
              <RollingNumber
                value={maxScore !== null ? Math.round(maxScore) : 0}
                lineHeight={24}
                style={{ ...typography.title3, color: colors.accent, fontWeight: '700' }}
              />
              <Text style={[typography.caption1, { color: colors.textMuted }]}>最高分</Text>
            </View>
            <View style={[styles.divider, { backgroundColor: colors.separator }]} />
            <View style={styles.metricCell}>
              <Text style={[typography.title3, { color: colors.text, fontWeight: '700' }]}>
                {passRate !== null
                  ? `${Math.round(passRate <= 1 ? passRate * 100 : passRate)}%`
                  : `${rows.length}人`}
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                {passRate !== null ? '及格率' : '统计人数'}
              </Text>
            </View>
          </View>
        ) : null}

        {summaryText ? (
          <Card variant="soft">
            <Text style={[typography.body, { color: colors.text }]}>{summaryText}</Text>
          </Card>
        ) : null}

        {rows.length > 0 ? (
          <View style={{ gap: spacing.xs }}>
            <SectionHeader title={`学生明细（${rows.length} 人）`} />
            <GroupedList variant="flat">
              {rows.slice(0, 40).map((row, idx) => {
                const name = String(row.name || row.student_name || row.student || `学生${idx + 1}`);
                const score = row.score ?? row.total ?? row.value;
                const rank = row.rank;
                return (
                  <Row
                    key={`${name}-${idx}`}
                    title={rank ? `#${String(rank)} ${name}` : name}
                    subtitle={
                      typeof row.comment === 'string'
                        ? row.comment
                        : typeof row.level === 'string'
                          ? row.level
                          : undefined
                    }
                    trailing={
                      score !== undefined ? (
                        <Pill label={`${String(score)} 分`} tone={idx < 3 ? 'accent' : 'neutral'} />
                      ) : null
                    }
                  />
                );
              })}
            </GroupedList>
          </View>
        ) : null}

        <Button
          title="复制成绩摘要（不含隐私排名）"
          icon="doc.on.doc"
          variant="secondary"
          onPress={() => onCopySummary(buildCopyText())}
          fullWidth
        />
      </View>
    );
  }

  // Domain 2: Seating
  if (detail.domain === 'seating') {
    const seats = asArray(res.seats || res.assignments || res.grid || res.rows);
    const parsedSeats: { label: string; detail: string }[] = [];
    seats.forEach((item, idx) => {
      if (Array.isArray(item)) {
        const names = item
          .map((cell) => {
            if (typeof cell === 'string') return cell;
            const c = asRecord(cell);
            return String(c.name || c.student_name || c.student || '空位');
          })
          .join(' · ');
        parsedSeats.push({ label: `第 ${idx + 1} 排`, detail: names });
      } else {
        const rec = asRecord(item);
        const label = String(
          rec.group ||
            rec.seat ||
            (rec.row && rec.col ? `${String(rec.row)}排${String(rec.col)}列` : `座位 ${idx + 1}`),
        );
        const value = formatReadableValue(
          rec.student_name || rec.student || rec.name || rec.members || rec.names,
        );
        parsedSeats.push({ label, detail: value });
      }
    });

    return (
      <View style={{ gap: spacing.md }}>
        <View
          style={[
            styles.podium,
            { backgroundColor: colors.surfaceSoft, borderColor: colors.border, borderRadius: radii.sm },
          ]}>
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
            讲台方向
          </Text>
        </View>
        {summaryText ? (
          <Card variant="soft">
            <Text style={[typography.footnote, { color: colors.text }]}>{summaryText}</Text>
          </Card>
        ) : null}
        {parsedSeats.length > 0 ? (
          <GroupedList variant="flat">
            {parsedSeats.map((s, idx) => (
              <Row key={`${s.label}-${idx}`} title={s.label} subtitle={s.detail} />
            ))}
          </GroupedList>
        ) : null}
        <Button
          title="复制座位方案"
          icon="doc.on.doc"
          variant="secondary"
          onPress={() =>
            onCopySummary(
              [
                `【${String(detail.input?.title || '座位表方案')}】`,
                ...parsedSeats.map((s) => `${s.label}：${s.detail}`),
              ].join('\n'),
            )
          }
          fullWidth
        />
      </View>
    );
  }

  // Domain 3: Duty
  const schedule = asArray(res.schedule || res.groups || res.rotations || res.days || res.rows);
  const parsedDuty = schedule.map((item, idx) => {
    const rec = asRecord(item);
    const title = String(rec.day || rec.date || rec.group || rec.title || `第 ${idx + 1} 组`);
    const members = formatReadableValue(rec.members || rec.students || rec.names || rec.area);
    const area = typeof rec.area === 'string' && rec.members ? rec.area : undefined;
    return { title, members, area };
  });

  // Fallback key-value view for custom fields
  const kvEntries = Object.entries(res).filter(
    ([k]) => !['summary', 'overview', 'note', 'schedule', 'groups', 'rotations', 'days', 'rows'].includes(k),
  );

  return (
    <View style={{ gap: spacing.md }}>
      {summaryText ? (
        <Card variant="soft">
          <Text style={[typography.body, { color: colors.text }]}>{summaryText}</Text>
        </Card>
      ) : null}
      {parsedDuty.length > 0 ? (
        <GroupedList variant="flat">
          {parsedDuty.map((d, idx) => (
            <Row
              key={`${d.title}-${idx}`}
              title={d.title}
              subtitle={d.members}
              trailing={d.area ? <Pill label={d.area} tone="neutral" /> : null}
            />
          ))}
        </GroupedList>
      ) : kvEntries.length > 0 ? (
        <GroupedList variant="flat">
          {kvEntries.slice(0, 16).map(([k, v]) => (
            <Row key={k} title={k} subtitle={formatReadableValue(v)} />
          ))}
        </GroupedList>
      ) : (
        <EmptyState icon="list.bullet.clipboard" title="该方案暂无更多结构化明细" />
      )}
      <Button
        title="复制值日安排"
        icon="doc.on.doc"
        variant="secondary"
        onPress={() =>
          onCopySummary(
            [
              `【${String(detail.input?.title || '值日安排')}】`,
              ...parsedDuty.map((d) => `${d.title}：${d.members}`),
              summaryText || null,
            ]
              .filter(Boolean)
              .join('\n'),
          )
        }
        fullWidth
      />
    </View>
  );
}

export function SpaceClassroomSheet({ visible, onClose }: SpaceClassroomSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();

  const [domain, setDomain] = useState<ClassroomDomain>('grades');
  const [detail, setDetail] = useState<ClassroomObjectDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [creating, setCreating] = useState(false);
  const [planTitle, setPlanTitle] = useState('');
  const [computing, setComputing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [preview, setPreview] = useState<CoreClassroomComputeResponse | null>(null);

  const dashboard = useDashboardQuery();
  const listQuery = useClassroomObjectsQuery(domain, visible);
  const records = listQuery.data ?? [];
  const paginatedRecords = usePaginatedList(records, {
    initialSize: 8,
    pageSize: 8,
    resetKey: domain,
  });
  const students = useMemo(() => dashboard.data?.students ?? [], [dashboard.data?.students]);
  const primaryClass = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of students) {
      if (!s.class_name) continue;
      counts.set(s.class_name, (counts.get(s.class_name) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  }, [students]);
  const classStudents = useMemo(
    () => students.filter((s) => !primaryClass || s.class_name === primaryClass),
    [primaryClass, students],
  );

  const openDetail = async (id: string) => {
    if (!workspaceId) return;
    setLoadingDetail(true);
    try {
      const rec = await readClassroomObject(workspaceId, domain, id);
      setDetail(rec);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取方案详情失败', 'error');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleRunCoreCompute = async () => {
    if (!workspaceId || computing) return;
    if (classStudents.length === 0) {
      showToast('当前工作区暂无学生名单，请先在「班级」导入花名册', 'warning');
      return;
    }
    setComputing(true);
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const className = primaryClass || classStudents[0]?.class_name || '默认班';
      const title =
        planTitle.trim() ||
        `${className}${domain === 'grades' ? '成绩增值分析' : domain === 'seating' ? '智能排座方案' : '两周值日排班'}（${todayIso}）`;
      let input: Record<string, unknown>;
      if (domain === 'seating') {
        const cols = 6;
        const rowsCount = Math.max(2, Math.ceil(classStudents.length / cols));
        input = {
          title,
          class_name: className,
          rows: rowsCount,
          columns: cols,
          group_size: 4,
          student_ids: classStudents.map((s) => s.student_id),
          constraints: { gender_strategy: 'ignore' },
        };
      } else if (domain === 'duty') {
        input = {
          title,
          class_name: className,
          start_date: todayIso,
          days: 10,
          weekdays: [1, 2, 3, 4, 5],
          student_ids: classStudents.map((s) => s.student_id),
          posts: [
            { id: 'sweep', name: '扫地整理', count: Math.min(2, Math.max(1, classStudents.length)), weight: 1, gender: 'any' },
            { id: 'board', name: '擦黑板关窗', count: 1, weight: 1, gender: 'any' },
          ],
          max_per_day: 1,
          max_days_per_week: 2,
        };
      } else {
        // NEVER fabricate hardcoded 80-point scores for real students; extract real latest trajectory scores only.
        const scoredRows = classStudents
          .slice(0, 60)
          .map((s, idx) => {
            const trajRaw = (s as { profile?: { trajectory?: { score?: number; score_rate?: number; subject?: string }[] } }).profile?.trajectory;
            const traj = Array.isArray(trajRaw) ? trajRaw : [];
            const latest = traj[traj.length - 1];
            const val =
              typeof latest?.score_rate === 'number'
                ? latest.score_rate
                : typeof latest?.score === 'number'
                  ? latest.score
                  : null;
            if (val === null || !Number.isFinite(val)) return null;
            const subj = (latest?.subject || '综合').trim() || '综合';
            return {
              row_id: `r-${idx + 1}`,
              student_id: s.student_id,
              name: s.name,
              class_name: s.class_name,
              scores: { [subj]: Math.round(val) },
              subjectName: subj,
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x));

        if (scoredRows.length < 2) {
          showToast('当前班级暂无足够真实成绩轨迹，请先到「拍照录分」或「智学网」导入真实分数', 'warning');
          setComputing(false);
          return;
        }
        const primarySubj = scoredRows[0].subjectName;
        input = {
          title,
          class_name: className,
          date: todayIso,
          subjects: [{ name: primarySubj, max_score: 100 }],
          rows: scoredRows.map(({ subjectName: _ignored, ...rest }) => rest),
        };
      }
      const res = await computeCoreClassroom(workspaceId, { domain, input });
      setPreview(res);
      triggerSuccessHaptic();
      showToast(res.can_save ? 'Core 引擎计算完成，可直接保存' : '计算完成，请查看提示', res.can_save ? 'success' : 'warning');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Core 引擎计算失败', 'error');
    } finally {
      setComputing(false);
    }
  };

  const handleSavePreview = async () => {
    if (!workspaceId || !preview || !preview.can_save || saving) return;
    setSaving(true);
    try {
      const id = `${domain}-${Date.now().toString(36)}`;
      await saveCoreClassroom(workspaceId, {
        domain,
        id,
        expectedRevision: 0,
        computed: preview.computed,
        sourceRequest: preview.source_request,
      });
      triggerSuccessHaptic();
      showToast('已通过 Core 校验并保存到云端', 'success');
      setPreview(null);
      setCreating(false);
      setPlanTitle('');
      void listQuery.refetch();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (!workspaceId || !detail || actionBusy) return;
    setActionBusy(true);
    try {
      await publishCoreClassroom(workspaceId, {
        domain: detail.domain,
        id: detail.id,
        expectedRevision: detail.revision,
      });
      triggerSuccessHaptic();
      showToast('已发布为教学任务并同步全端', 'success');
      await openDetail(detail.id);
      void listQuery.refetch();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发布失败', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRestoreVersion = async (targetRevision: number) => {
    if (!workspaceId || !detail || actionBusy) return;
    setActionBusy(true);
    try {
      await restoreCoreClassroom(workspaceId, {
        domain: detail.domain,
        id: detail.id,
        expectedRevision: detail.revision,
        targetRevision,
      });
      triggerSuccessHaptic();
      showToast(`已回滚至版本 v${targetRevision}`, 'success');
      await openDetail(detail.id);
      void listQuery.refetch();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '回滚失败', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const versionsList = Array.isArray((detail as unknown as { versions?: { revision?: number }[] })?.versions)
    ? ((detail as unknown as { versions?: { revision?: number }[] }).versions ?? [])
    : [];

  return (
    <Sheet
      visible={visible}
      title={detail ? String(detail.input?.title || DOMAIN_LABEL[domain]) : creating ? `Core 引擎新建${DOMAIN_LABEL[domain]}` : 'Core 班级引擎'}
      onClose={() => {
        if (detail) {
          setDetail(null);
        } else if (creating) {
          setCreating(false);
          setPreview(null);
        } else {
          onClose();
        }
      }}
      trailingLabel={detail || creating ? '返回列表' : undefined}
      onTrailingPress={
        detail
          ? () => setDetail(null)
          : creating
            ? () => {
                setCreating(false);
                setPreview(null);
              }
            : undefined
      }>
      {detail ? (
        <View style={{ gap: spacing.md }}>
          <Card>
            <View style={{ gap: spacing.xs }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Pill label={`${DOMAIN_LABEL[detail.domain]} · Core 同源`} tone="accent" />
                <Pill label={`v${detail.revision}`} tone="neutral" size="sm" />
              </View>
              <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                {String(detail.input?.title || detail.id)}
              </Text>
              <Text style={[typography.footnote, { color: colors.textMuted }]}>
                {detail.input?.class_name ? `${String(detail.input.class_name)} · ` : ''}
                {detail.task_id ? '已发布到任务板' : '草稿已存云端'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.xs }}>
                {!detail.task_id ? (
                  <Button
                    title={actionBusy ? '发布中…' : '一键发布为任务'}
                    size="sm"
                    loading={actionBusy}
                    onPress={() => void handlePublish()}
                  />
                ) : null}
                {versionsList
                  .filter((v) => typeof v.revision === 'number' && v.revision < detail.revision)
                  .slice(-1)
                  .map((v) => (
                    <Button
                      key={v.revision}
                      title={`回滚到 v${v.revision}`}
                      size="sm"
                      variant="secondary"
                      disabled={actionBusy}
                      onPress={() => void handleRestoreVersion(Number(v.revision))}
                    />
                  ))}
              </View>
            </View>
          </Card>

          <ClassroomDetailContent
            detail={detail}
            onCopySummary={(text) => {
              void copyTextToClipboard(text).then((ok) => {
                if (ok) {
                  triggerSuccessHaptic();
                  showToast('方案内容已复制', 'success');
                }
              });
            }}
          />
        </View>
      ) : creating ? (
        <View style={{ gap: spacing.md }}>
          <Card variant="soft" padding="md">
            <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
              调用固定 Core fc89b3bc 算法引擎计算（{primaryClass || '当前班'}共 {classStudents.length} 人），校验通过后写入统一云端版本表。
            </Text>
            <TextInput
              value={planTitle}
              onChangeText={setPlanTitle}
              placeholder={`方案名称（留空自动生成）`}
              placeholderTextColor={colors.textDim}
              style={{
                marginTop: spacing.sm,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
                borderRadius: radii.md,
                backgroundColor: colors.surface,
                color: colors.text,
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontSize: 14,
              }}
            />
            <View style={{ marginTop: spacing.sm }}>
              <Button
                title={computing ? '正在运行 Core 引擎…' : `运行 Core ${DOMAIN_LABEL[domain]}计算`}
                loading={computing}
                onPress={() => void handleRunCoreCompute()}
                fullWidth
              />
            </View>
          </Card>

          {preview ? (
            <Card variant="soft" padding="md">
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Pill label={`Core ${preview.core_commit.slice(0, 8)}`} tone="accent" size="sm" />
                <Pill label={preview.can_save ? '校验通过' : '存在待核对项'} tone={preview.can_save ? 'success' : 'warning'} size="sm" />
              </View>
              {preview.issues.length > 0 ? (
                <View style={{ gap: 4, marginTop: spacing.xs }}>
                  {preview.issues.slice(0, 4).map((iss, idx) => (
                    <Text key={idx} style={[typography.caption1, { color: colors.textMuted }]}>
                      · {iss.message || iss.code}
                    </Text>
                  ))}
                </View>
              ) : null}
              <Text style={[typography.caption1, { color: colors.textMuted, marginTop: spacing.xs }]}>
                {formatReadableValue(preview.result)}
              </Text>
              {preview.can_save ? (
                <View style={{ marginTop: spacing.sm }}>
                  <Button
                    title={saving ? '正在保存…' : '保存方案到云端（可回滚/发布）'}
                    loading={saving}
                    onPress={() => void handleSavePreview()}
                    fullWidth
                  />
                </View>
              ) : null}
            </Card>
          ) : null}
        </View>
      ) : (
        <View style={{ gap: spacing.lg }}>
          <SegmentedControl<ClassroomDomain>
            value={domain}
            onChange={(d) => {
              setDomain(d);
              setPreview(null);
            }}
            options={[
              { value: 'grades', label: '成绩增值' },
              { value: 'seating', label: '智能排座' },
              { value: 'duty', label: '智能值日' },
            ]}
          />

          <Button
            title={`用 Core 引擎新建${DOMAIN_LABEL[domain]}`}
            icon="sparkles"
            variant="secondary"
            onPress={() => setCreating(true)}
            fullWidth
          />

          {listQuery.isLoading || loadingDetail ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </View>
          ) : records.length > 0 ? (
            <View>
              <GroupedList variant="flat">
                {paginatedRecords.visibleItems.map((item) => (
                  <Row
                    key={item.id}
                    title={item.title}
                    subtitle={[item.class_name, `v${item.revision}`, item.task_id ? '已发布' : null].filter(Boolean).join(' · ')}
                    icon={
                      domain === 'grades'
                        ? 'chart.bar.xaxis'
                        : domain === 'seating'
                          ? 'square.grid.3x3'
                          : 'list.bullet.clipboard'
                    }
                    chevron
                    onPress={() => void openDetail(item.id)}
                  />
                ))}
              </GroupedList>
              <ListFoldFooter
                visibleCount={paginatedRecords.visibleCount}
                totalCount={paginatedRecords.totalCount}
                initialSize={paginatedRecords.initialSize}
                nextStep={paginatedRecords.nextStep}
                hasMore={paginatedRecords.hasMore}
                canCollapse={paginatedRecords.canCollapse}
                currentPage={paginatedRecords.currentPage}
                totalPages={paginatedRecords.totalPages}
                unitLabel="条记录"
                onLoadMore={paginatedRecords.loadMore}
                onCollapse={paginatedRecords.collapse}
              />
            </View>
          ) : (
            <EmptyState
              icon="square.grid.2x2"
              title={`暂无${DOMAIN_LABEL[domain]}`}
              message="点上方「用 Core 引擎新建」可在手机上直接运行同源算法并同步桌面端。"
            />
          )}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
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
  podium: {
    alignItems: 'center',
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
