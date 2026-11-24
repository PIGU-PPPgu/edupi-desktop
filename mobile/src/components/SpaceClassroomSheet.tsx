import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  readClassroomObject,
  type ClassroomDomain,
  type ClassroomObjectDetail,
} from '@/api';
import { useClassroomObjectsQuery } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  GroupedList,
  Pill,
  RollingNumber,
  Row,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  triggerSuccessHaptic,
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
  const { colors, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();

  const [domain, setDomain] = useState<ClassroomDomain>('grades');
  const [detail, setDetail] = useState<ClassroomObjectDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const listQuery = useClassroomObjectsQuery(domain, visible);
  const records = listQuery.data ?? [];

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

  return (
    <Sheet
      visible={visible}
      title={detail ? String(detail.input?.title || DOMAIN_LABEL[domain]) : '班级方案'}
      onClose={() => {
        if (detail) {
          setDetail(null);
        } else {
          onClose();
        }
      }}
      trailingLabel={detail ? '返回列表' : undefined}
      onTrailingPress={detail ? () => setDetail(null) : undefined}>
      {detail ? (
        <View style={{ gap: spacing.md }}>
          <Card>
            <View style={{ gap: spacing.xs }}>
              <Pill label={DOMAIN_LABEL[detail.domain]} tone="accent" />
              <Text style={[typography.title2, { color: colors.text, marginTop: 4 }]}>
                {String(detail.input?.title || detail.id)}
              </Text>
              <Text style={[typography.footnote, { color: colors.textMuted }]}>
                {detail.input?.class_name ? `${String(detail.input.class_name)} · ` : ''}
                版本 v{detail.revision}
              </Text>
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
      ) : (
        <View style={{ gap: spacing.lg }}>
          <SegmentedControl<ClassroomDomain>
            value={domain}
            onChange={setDomain}
            options={[
              { value: 'grades', label: '成绩' },
              { value: 'seating', label: '座位' },
              { value: 'duty', label: '值日' },
            ]}
          />

          {listQuery.isLoading || loadingDetail ? (
            <View style={{ gap: spacing.sm }}>
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </View>
          ) : records.length > 0 ? (
            <GroupedList variant="flat">
              {records.map((item) => (
                <Row
                  key={item.id}
                  title={item.title}
                  subtitle={[item.class_name, `v${item.revision}`].filter(Boolean).join(' · ')}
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
          ) : (
            <EmptyState
              icon="square.grid.2x2"
              title={`暂无${DOMAIN_LABEL[domain]}`}
              message="在桌面端生成或保存方案后，这里会实时同步查看。"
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
