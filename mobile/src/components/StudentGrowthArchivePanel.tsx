import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { fetchClassroomStudios } from '@/api';
import {
  useWslhGrowthPreflightQuery,
  useWslhStudentTimelineQuery,
} from '@/api/wslh/queries';
import type { WslhStudentProfileBundle, WslhTimelineFilter } from '@/api/wslh/types';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  ListFoldFooter,
  Pill,
  SectionHeader,
  SkeletonCard,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  usePaginatedList,
  useToast,
} from '@/ui';
import { exportHtmlPdfAndShare } from '@/utils/artifactExport';
import type {
  CommentsStudioState,
  MentorPairStudioState,
  PointsStudioState,
} from '@/utils/classroomStudioLogic';

const TIMELINE_FILTERS: readonly { id: WslhTimelineFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'positive', label: '正向成长' },
  { id: 'attendance_participation', label: '考勤值日' },
  { id: 'class_participation', label: '课堂参与' },
  { id: 'risk_support', label: '关注支持' },
];

const DIMENSION_LABELS: readonly { key: string; label: string; weight: number }[] = [
  { key: 'identity', label: '基本信息', weight: 10 },
  { key: 'positiveGrowth', label: '正向成长', weight: 25 },
  { key: 'attendanceService', label: '考勤值日', weight: 20 },
  { key: 'classParticipation', label: '课堂参与', weight: 20 },
  { key: 'academics', label: '学业表现', weight: 15 },
  { key: 'teacherSupport', label: '教师跟进', weight: 10 },
];

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface StudentGrowthArchivePanelProps {
  workspaceId: string | null;
  studentName: string;
  className?: string;
  wslhStudentId: string | null;
  wslhBundle?: WslhStudentProfileBundle | null;
  edupiTraits?: string[];
  edupiEvents?: { date?: string | null; summary?: string | null; kind?: string | null }[];
  trajectory?: { date?: string | null; event?: string | null; score?: number | null; note?: string | null }[];
  parentNotes?: { date?: string | null; note?: string | null }[];
}

interface TimelineRow {
  key: string;
  date: string;
  tag: string;
  title: string;
  detail: string;
  delta?: number;
}

export function StudentGrowthArchivePanel({
  workspaceId,
  studentName,
  className,
  wslhStudentId,
  wslhBundle,
  edupiTraits = [],
  edupiEvents = [],
  trajectory = [],
  parentNotes = [],
}: StudentGrowthArchivePanelProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const router = useRouter();

  const [filter, setFilter] = useState<WslhTimelineFilter>('all');
  const [exporting, setExporting] = useState(false);

  const timelineQuery = useWslhStudentTimelineQuery(
    wslhStudentId,
    filter,
    Boolean(wslhStudentId),
  );
  const preflightQuery = useWslhGrowthPreflightQuery(Boolean(wslhStudentId));

  const studiosQuery = useQuery({
    queryKey: ['classroom-studios', workspaceId, className || 'auto'],
    enabled: Boolean(workspaceId),
    queryFn: () => fetchClassroomStudios(workspaceId!, className || undefined),
    staleTime: 60_000,
  });

  const cleanName = studentName.trim();

  const studioFacts = useMemo(() => {
    const studios = studiosQuery.data?.studios ?? [];
    const commentsRec = studios.find((s) => s.kind === 'comments')?.state_json as
      | CommentsStudioState
      | undefined;
    const mentorRec = studios.find((s) => s.kind === 'mentor_pair')?.state_json as
      | MentorPairStudioState
      | undefined;
    const pointsRec = studios.find((s) => s.kind === 'points')?.state_json as
      | PointsStudioState
      | undefined;

    const commentStudent = (commentsRec?.students ?? []).find(
      (s) => String(s.name || '').trim() === cleanName,
    );
    const pointStudent = (pointsRec?.students ?? []).find(
      (s) => String(s.name || '').trim() === cleanName,
    );
    const mentorLogs = (mentorRec?.logs ?? []).filter(
      (l) => l.actorName === cleanName || l.partnerName === cleanName,
    );
    const mentorGroup = (mentorRec?.pairs ?? []).find((p) => p.members.includes(cleanName));
    const mentorRole = mentorGroup
      ? mentorGroup.mentors.includes(cleanName)
        ? '小师傅'
        : '小徒弟'
      : null;

    return {
      commentStudent,
      pointStudent,
      mentorLogs,
      mentorGroup,
      mentorRole,
    };
  }, [studiosQuery.data?.studios, cleanName]);

  const preflightStudent = useMemo(() => {
    const list = preflightQuery.data?.students ?? [];
    if (wslhStudentId) {
      const byId = list.find((s) => s.studentId === wslhStudentId);
      if (byId) return byId;
    }
    return list.find((s) => String(s.studentName || '').trim() === cleanName) ?? null;
  }, [preflightQuery.data?.students, wslhStudentId, cleanName]);

  // Fallback completeness calculation when WSLH preflight isn't available
  const completenessInfo = useMemo(() => {
    if (preflightStudent) {
      return {
        score: Math.max(0, Math.min(100, Math.round(preflightStudent.completeness || 0))),
        level: preflightStudent.level,
        missing: preflightStudent.missingDimensions ?? [],
        fromWslh: true,
        termName: preflightQuery.data?.term?.label || preflightQuery.data?.term?.name || '本学期',
      };
    }
    let score = 10; // identity
    const missing: string[] = [];
    const hasPos =
      (wslhBundle?.moments?.length ?? 0) > 0 ||
      (wslhBundle?.behaviorRecords?.length ?? 0) > 0 ||
      edupiTraits.length > 0;
    if (hasPos) score += 25;
    else missing.push('正向成长');

    const hasAtt = (wslhBundle?.attendanceRecords?.length ?? 0) > 0;
    if (hasAtt) score += 20;
    else missing.push('考勤值日');

    const hasClass =
      edupiEvents.length > 0 ||
      studioFacts.mentorLogs.length > 0 ||
      (studioFacts.pointStudent?.total ?? 0) !== 0;
    if (hasClass) score += 20;
    else missing.push('课堂参与');

    const hasAcad = trajectory.length > 0;
    if (hasAcad) score += 15;
    else missing.push('学业表现');

    const hasSupport =
      (wslhBundle?.followups?.length ?? 0) > 0 ||
      (wslhBundle?.careRecords?.length ?? 0) > 0 ||
      parentNotes.length > 0;
    if (hasSupport) score += 10;
    else missing.push('教师跟进');

    const level = score >= 75 ? 'complete' : score >= 45 ? 'suggested' : 'sparse';
    return { score, level, missing, fromWslh: false, termName: '本学期' };
  }, [
    preflightStudent,
    preflightQuery.data?.term,
    wslhBundle,
    edupiTraits.length,
    edupiEvents.length,
    studioFacts.mentorLogs.length,
    studioFacts.pointStudent?.total,
    trajectory.length,
    parentNotes.length,
  ]);

  const timelineItems = useMemo<TimelineRow[]>(() => {
    const remote = timelineQuery.data?.items ?? [];
    if (remote.length > 0) {
      return remote.map((it, idx) => ({
        key: it.id || it._id || `tl-${idx}`,
        date: String(it.date || it.occurredAt || it.createdAt || '').slice(0, 10),
        tag: it.category || it.type || it.kind || '记录',
        title: it.title || it.summary || it.content || '成长记录',
        detail: String(
          it.detail || (it.title && (it.summary || it.content) ? it.summary || it.content : '') || '',
        ),
        delta: typeof it.scoreDelta === 'number' ? it.scoreDelta : undefined,
      }));
    }
    // Local unified fallback timeline
    const merged: TimelineRow[] = [];
    for (let i = 0; i < studioFacts.mentorLogs.length; i += 1) {
      const m = studioFacts.mentorLogs[i];
      merged.push({
        key: `mentor-${m.id || i}`,
        date: m.date || '',
        tag: `师徒·${m.label}`,
        title: `${m.actorName}${m.partnerName ? ` ↔ ${m.partnerName}` : ''}`,
        detail: m.topic || m.groupLabel,
        delta: m.delta,
      });
    }
    for (let i = 0; i < edupiEvents.length; i += 1) {
      const e = edupiEvents[i];
      if (!e.summary) continue;
      merged.push({
        key: `ev-${i}`,
        date: String(e.date || '').slice(0, 10),
        tag: e.kind || '观察',
        title: e.summary,
        detail: '',
      });
    }
    for (let i = 0; i < trajectory.length; i += 1) {
      const t = trajectory[i];
      merged.push({
        key: `tr-${i}`,
        date: String(t.date || '').slice(0, 10),
        tag: t.event || '学业',
        title: typeof t.score === 'number' ? `${t.event || '测验'} · ${t.score} 分` : t.event || '轨迹',
        detail: t.note || '',
      });
    }
    merged.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return merged;
  }, [timelineQuery.data?.items, studioFacts.mentorLogs, edupiEvents, trajectory]);

  const pagedTimeline = usePaginatedList(timelineItems, {
    initialSize: 8,
    pageSize: 8,
    resetKey: `${cleanName}-${filter}`,
  });

  const handleExportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const commentText = studioFacts.commentStudent?.comment?.trim() || '';
      const timelineHtml = timelineItems
        .slice(0, 30)
        .map(
          (it) =>
            `<tr><td>${escapeHtml(it.date || '—')}</td><td>${escapeHtml(it.tag)}</td><td>${escapeHtml(it.title)}${
              it.detail ? `<div class="sub">${escapeHtml(it.detail)}</div>` : ''
            }</td></tr>`,
        )
        .join('');
      const traitsHtml = edupiTraits.length
        ? `<p class="chips">${edupiTraits.map((t) => `<span class="chip">${escapeHtml(t)}</span>`).join('')}</p>`
        : '<p class="muted">暂无特征标签</p>';
      const mentorHtml =
        studioFacts.mentorLogs.length > 0
          ? `<p>当前分组：${escapeHtml(studioFacts.mentorGroup?.groupLabel || '—')}（${escapeHtml(studioFacts.mentorRole || '成员')}）· 累计 ${studioFacts.mentorLogs.length} 条师徒互动记录。</p>`
          : '<p class="muted">暂无师徒互动记录</p>';

      const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8" />
<style>
  @page { size: A4; margin: 18mm 16mm; }
  body { font-family: -apple-system, "PingFang SC", "Hiragino Sans GB", sans-serif; color: #18181b; font-size: 12px; line-height: 1.6; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { color: #71717a; font-size: 11px; margin-bottom: 16px; border-bottom: 1px solid #e4e4e7; padding-bottom: 10px; }
  h2 { font-size: 13px; margin: 16px 0 6px; padding-left: 8px; border-left: 3px solid #18181b; }
  .box { border: 1px solid #e4e4e7; border-radius: 6px; padding: 10px 12px; background: #fafafa; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0; }
  .chip { display: inline-block; padding: 2px 8px; border: 1px solid #d4d4d8; border-radius: 999px; font-size: 11px; }
  .muted { color: #71717a; }
  .sub { color: #52525b; font-size: 11px; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 11px; }
  th, td { border: 1px solid #e4e4e7; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f4f4f5; font-weight: 600; }
  .footer { margin-top: 24px; color: #a1a1aa; font-size: 10px; text-align: right; }
</style></head><body>
  <h1>${escapeHtml(cleanName)} · 学生成长档案</h1>
  <div class="meta">班级：${escapeHtml(className || '未分班')} · 学期：${escapeHtml(completenessInfo.termName)} · 档案完整度：${completenessInfo.score}% · 导出日期：${today}</div>
  <h2>阶段评语</h2>
  <div class="box">${commentText ? escapeHtml(commentText).replace(/\n/g, '<br/>') : '<span class="muted">尚未生成评语（可在 EduPi「评语与成长档案」中由 AI 起草并审校）。</span>'}</div>
  <h2>画像特征与积分</h2>
  <p>班级荣誉积分：${studioFacts.pointStudent ? `${studioFacts.pointStudent.total} 分（可用余额 ${studioFacts.pointStudent.balance} 分）` : '—'}</p>
  ${traitsHtml}
  <h2>小组师徒互动</h2>
  ${mentorHtml}
  <h2>成长时间线（近 ${Math.min(30, timelineItems.length)} 条）</h2>
  ${
    timelineHtml
      ? `<table><thead><tr><th style="width:76px">日期</th><th style="width:88px">类别</th><th>内容</th></tr></thead><tbody>${timelineHtml}</tbody></table>`
      : '<p class="muted">暂无时间线记录</p>'
  }
  <div class="footer">EduPi × 万事留痕 · 仅供教师内部审阅与家校沟通</div>
</body></html>`;

      await exportHtmlPdfAndShare({
        html,
        dialogTitle: `${cleanName} · 成长档案 PDF (${today})`,
      });
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '导出 PDF 失败', 'error');
    } finally {
      setExporting(false);
    }
  };

  const levelLabel =
    completenessInfo.level === 'complete'
      ? '完整'
      : completenessInfo.level === 'suggested'
        ? '建议补充'
        : '偏少';

  return (
    <View style={{ gap: spacing.md }}>
      {/* 6-Dimension Completeness Card */}
      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <View style={{ gap: 2 }}>
            <Text style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
              {completenessInfo.termName}成长档案
            </Text>
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              6 维素材完整度 {completenessInfo.score}%（{levelLabel}）
            </Text>
          </View>
          <Button
            title={exporting ? '导出中…' : '导出 PDF'}
            icon="doc.richtext"
            size="sm"
            variant="secondary"
            disabled={exporting}
            onPress={() => void handleExportPdf()}
          />
        </View>
        <View style={[styles.barTrack, { backgroundColor: colors.surfaceSoft }]}>
          <View
            style={[
              styles.barFill,
              {
                width: `${completenessInfo.score}%`,
                backgroundColor: completenessInfo.score >= 75 ? colors.success : colors.accent,
              },
            ]}
          />
        </View>
        {preflightStudent?.dimensionScores ? (
          <View style={styles.chipWrap}>
            {DIMENSION_LABELS.map((d) => {
              const val = Number(preflightStudent.dimensionScores?.[d.key] ?? 0);
              return (
                <Pill
                  key={d.key}
                  label={`${d.label} ${val}/${d.weight}`}
                  tone={val > 0 ? 'neutral' : 'warning'}
                />
              );
            })}
          </View>
        ) : completenessInfo.missing.length > 0 ? (
          <Text style={[typography.caption2, { color: colors.textDim }]}>
            待补充维度：{completenessInfo.missing.join('、')}
          </Text>
        ) : null}
      </Card>

      {/* AI Comment Draft Summary Card */}
      <Card style={{ gap: 8 }}>
        <View style={styles.rowBetween}>
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
            阶段评语草稿
          </Text>
          <Pressable
            onPress={() => {
              triggerLightHaptic();
              router.push({
                pathname: '/classroom-studio',
                params: { tab: 'comments', ...(className ? { className } : {}) },
              } as unknown as Href);
            }}>
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
              {studioFacts.commentStudent?.comment ? '去审校 / AI 换句式' : '去 AI 写评语'}
            </Text>
          </Pressable>
        </View>
        {studioFacts.commentStudent?.comment ? (
          <>
            <Text style={[typography.footnote, { color: colors.text }]}>
              {studioFacts.commentStudent.comment}
            </Text>
            <View style={styles.chipWrap}>
              <Pill
                label={studioFacts.commentStudent.approved ? '已定稿' : '待定稿草稿'}
                tone={studioFacts.commentStudent.approved ? 'success' : 'neutral'}
              />
              {studioFacts.commentStudent.lowEvidence ? (
                <Pill label="证据偏少" tone="warning" />
              ) : null}
            </View>
          </>
        ) : (
          <Text style={[typography.caption1, { color: colors.textMuted }]}>
            暂未生成阶段评语。点右上角可基于成长记录一键 AI 起草。
          </Text>
        )}
      </Card>

      {/* Mentor-Apprentice Summary (shown when student has group or logs) */}
      {studioFacts.mentorGroup || studioFacts.mentorLogs.length > 0 ? (
        <Card style={{ gap: 6 }}>
          <View style={styles.rowBetween}>
            <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
              小组师徒互助
            </Text>
            <View style={styles.chipWrap}>
              {studioFacts.mentorGroup ? (
                <Pill label={studioFacts.mentorGroup.groupLabel} tone="neutral" />
              ) : null}
              {studioFacts.mentorRole ? (
                <Pill label={studioFacts.mentorRole} tone="accent" />
              ) : null}
            </View>
          </View>
          <Text style={[typography.caption1, { color: colors.textMuted }]}>
            累计参与 {studioFacts.mentorLogs.length} 次师徒提问 / 帮扶 / 查作业记录
          </Text>
          {studioFacts.mentorLogs.slice(0, 3).map((l) => (
            <Text key={l.id} style={[typography.caption2, { color: colors.text }]}>
              · {l.date} {l.label}
              {l.partnerName ? `（与 ${l.actorName === cleanName ? l.partnerName : l.actorName}）` : ''}
              {l.topic ? `：${l.topic}` : ''}
            </Text>
          ))}
        </Card>
      ) : null}

      {/* Unified 5-Category Growth Timeline (from WSLH studentTimeline.list + local fallback) */}
      <View style={{ gap: spacing.xs }}>
        <SectionHeader
          title={`成长时间线（${timelineItems.length}）`}
          actionLabel={wslhStudentId ? '刷新' : undefined}
          onAction={wslhStudentId ? () => void timelineQuery.refetch() : undefined}
        />

        {wslhStudentId ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {TIMELINE_FILTERS.map((f) => {
              const on = filter === f.id;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => {
                    triggerSelectionHaptic();
                    setFilter(f.id);
                  }}
                  style={[
                    styles.filterChip,
                    {
                      borderRadius: radii.pill,
                      borderColor: on ? colors.accent : colors.border,
                      backgroundColor: on ? colors.accentSoft : colors.surface,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      { color: on ? colors.accent : colors.textMuted, fontWeight: on ? '600' : '400' },
                    ]}>
                    {f.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {timelineQuery.isLoading ? (
          <SkeletonCard lines={3} />
        ) : timelineItems.length === 0 ? (
          <EmptyState icon="clock" title="当前分类下暂无成长记录" />
        ) : (
          <Card style={{ paddingVertical: 4 }}>
            {pagedTimeline.visibleItems.map((it, idx) => (
              <View
                key={it.key}
                style={[
                  styles.tlRow,
                  idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
                ]}>
                <View style={styles.rowBetween}>
                  <View style={styles.chipWrap}>
                    <Pill label={it.tag} tone="neutral" />
                    {typeof it.delta === 'number' && it.delta !== 0 ? (
                      <Pill label={it.delta > 0 ? `+${it.delta}` : `${it.delta}`} tone="accent" />
                    ) : null}
                  </View>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>{it.date || '—'}</Text>
                </View>
                <Text style={[typography.footnote, { color: colors.text }]}>{it.title}</Text>
                {it.detail ? (
                  <Text style={[typography.caption2, { color: colors.textMuted }]}>{it.detail}</Text>
                ) : null}
              </View>
            ))}
            <View style={{ paddingHorizontal: 8, paddingVertical: 6 }}>
              <ListFoldFooter
                totalCount={pagedTimeline.totalCount}
                visibleCount={pagedTimeline.visibleCount}
                initialSize={pagedTimeline.initialSize}
                nextStep={pagedTimeline.nextStep}
                hasMore={pagedTimeline.hasMore}
                canCollapse={pagedTimeline.canCollapse}
                currentPage={pagedTimeline.currentPage}
                totalPages={pagedTimeline.totalPages}
                unitLabel="条"
                onLoadMore={pagedTimeline.nextPage}
                onCollapse={pagedTimeline.prevPage}
                onPageChange={pagedTimeline.goToPage}
              />
            </View>
          </Card>
        )}
      </View>

    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  barTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  barFill: {
    height: 7,
    borderRadius: 999,
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: 1,
  },
  tlRow: {
    paddingVertical: 9,
    gap: 4,
  },
});
