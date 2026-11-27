import { useQuery } from '@tanstack/react-query';
import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Polyline, Text as SvgText } from 'react-native-svg';

import { fetchZhixueStatus } from '@/api';
import {
  useWslhBehaviorSummaryQuery,
  useWslhGradesQuery,
  useWslhRisksQuery,
  useWslhSeatingQuery,
  useWslhStudentsQuery,
  useWslhSwapSeatMutation,
} from '@/api/wslh/queries';
import type { WslhGradeImport, WslhGradeStudentRow, WslhStudent } from '@/api/wslh/types';
import { useSession } from '@/state/session';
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
  TransferGlowOverlay,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { exportHtmlPdfAndShare } from '@/utils/artifactExport';
import { copyTextToClipboard, formatGradeSummaryGroupNotice } from '@/utils/copyTemplates';

// === Native Module #1: Smart Classroom Seating Chart (全屏教室座位图 · M40 Upgrade) ===

function buildSeatingPrintHtml(params: {
  className: string;
  perspective: 'teacher' | 'student';
  cols: number;
  rows: (WslhStudent & { effectiveSeat: number })[][];
}): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const displayRows = params.perspective === 'student' ? [...params.rows].reverse() : params.rows;
  const groupCount = Math.ceil(params.cols / 2);
  const groupHeaders = Array.from({ length: groupCount }, (_, g) => `第 ${g + 1} 组`);

  const rowsHtml = displayRows
    .map((rowItems, rIdx) => {
      const ordered = params.perspective === 'student' ? [...rowItems].reverse() : rowItems;
      const cells = ordered
        .map((st, cIdx) => {
          const aisle = cIdx > 0 && cIdx % 2 === 0 ? 'margin-left:18px;' : '';
          return `<div class="desk" style="${aisle}"><div class="seat-no">${st.effectiveSeat}</div><div class="seat-name">${esc(st.name)}</div></div>`;
        })
        .join('');
      const rowNum = params.perspective === 'student' ? displayRows.length - rIdx : rIdx + 1;
      return `<div class="seat-row"><div class="row-idx">第${rowNum}排</div><div class="row-cells">${cells}</div></div>`;
    })
    .join('');

  const podiumBlock = `<div class="podium">讲台 · 黑板（${params.perspective === 'teacher' ? '老师讲台视角' : '教室后门视角'}）</div>`;

  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<style>
  @page { size: A4 landscape; margin: 14mm; }
  body { font-family: -apple-system, "PingFang SC", "Hiragino Sans GB", sans-serif; color: #181816; margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1.5px solid #D9541E; padding-bottom: 8px; margin-bottom: 14px; }
  .head h1 { font-size: 20px; margin: 0; }
  .head span { font-size: 12px; color: #666; }
  .podium { text-align: center; background: #F3EEE3; border: 1px solid #D8CFC0; border-radius: 8px; padding: 8px; font-weight: 600; font-size: 13px; margin: 10px 0; }
  .groups { display: flex; justify-content: space-around; padding-left: 48px; margin-bottom: 6px; font-size: 11px; color: #777; font-weight: 600; }
  .seat-row { display: flex; align-items: center; margin-bottom: 8px; }
  .row-idx { width: 44px; font-size: 11px; color: #888; flex-shrink: 0; }
  .row-cells { display: flex; flex: 1; gap: 6px; justify-content: center; }
  .desk { flex: 1; max-width: 112px; border: 1px solid #D6D0C4; border-radius: 7px; padding: 8px 4px; text-align: center; background: #FAF8F4; }
  .seat-no { font-size: 10px; color: #888; }
  .seat-name { font-size: 14px; font-weight: 600; margin-top: 2px; }
  .foot { margin-top: 14px; font-size: 11px; color: #888; text-align: right; }
</style></head><body>
  <div class="head"><h1>${esc(params.className || '班级')} · 教室座位表</h1><span>EduPi 生成 · ${new Date().toLocaleDateString('zh-CN')}</span></div>
  ${params.perspective === 'teacher' ? podiumBlock : ''}
  <div class="groups">${groupHeaders.map((g) => `<span>${g}</span>`).join('')}</div>
  ${rowsHtml}
  ${params.perspective === 'student' ? podiumBlock : ''}
  <div class="foot">共 ${params.rows.reduce((acc, r) => acc + r.length, 0)} 个座位 · ${params.cols} 列</div>
</body></html>`;
}

const GROUP_PALETTE = ['#D9541E', '#2F6BFF', '#16A34A', '#9333EA', '#CA8A04'] as const;

export function WslhSeatingSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassName } = useWslhSession();

  const seatingQuery = useWslhSeatingQuery(visible);
  const studentsQuery = useWslhStudentsQuery(visible);
  const behaviorSummaryQuery = useWslhBehaviorSummaryQuery(visible);
  const risksQuery = useWslhRisksQuery(visible);
  const swapMutation = useWslhSwapSeatMutation();

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [perspective, setPerspective] = useState<'teacher' | 'student'>('teacher');
  const [compactFit, setCompactFit] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [swapFlash, setSwapFlash] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const students = useMemo<WslhStudent[]>(() => {
    if (Array.isArray(seatingQuery.data?.students) && seatingQuery.data.students.length > 0) {
      return seatingQuery.data.students;
    }
    return Array.isArray(studentsQuery.data) ? studentsQuery.data : [];
  }, [seatingQuery.data?.students, studentsQuery.data]);

  const pointsById = useMemo(() => {
    const map = new Map<string, number>();
    const stats =
      behaviorSummaryQuery.data?.studentStats ??
      behaviorSummaryQuery.data?.studentTotals ??
      behaviorSummaryQuery.data?.students ??
      [];
    for (const s of stats) {
      if (s.studentId && typeof s.points === 'number') {
        map.set(s.studentId, s.points);
      }
    }
    return map;
  }, [behaviorSummaryQuery.data]);

  const riskStudentIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of risksQuery.data ?? []) {
      if (r.status === 'closed') continue;
      if (r.studentId) set.add(r.studentId);
      for (const sid of r.studentIds ?? []) set.add(sid);
    }
    return set;
  }, [risksQuery.data]);

  const appliedPlan = useMemo(
    () =>
      (seatingQuery.data?.plans ?? []).find((p) => p.status === 'applied') ??
      seatingQuery.data?.plans?.[0] ??
      null,
    [seatingQuery.data?.plans],
  );

  const cols = useMemo(() => {
    const c = appliedPlan?.layout?.cols;
    return typeof c === 'number' && c >= 4 && c <= 10 ? c : 6;
  }, [appliedPlan]);

  const { seated, unseated } = useMemo(() => {
    const withSeat: (WslhStudent & { effectiveSeat: number })[] = [];
    const withoutSeat: WslhStudent[] = [];
    for (const st of students) {
      const seatNum = typeof st.seatNo === 'number' && st.seatNo > 0 ? st.seatNo : 0;
      if (seatNum > 0) {
        withSeat.push({ ...st, effectiveSeat: seatNum });
      } else {
        withoutSeat.push(st);
      }
    }
    withSeat.sort((a, b) => a.effectiveSeat - b.effectiveSeat);
    if (withSeat.length === 0 && withoutSeat.length > 0) {
      return {
        seated: withoutSeat.map((st, idx) => ({ ...st, effectiveSeat: idx + 1 })),
        unseated: [] as WslhStudent[],
      };
    }
    return { seated: withSeat, unseated: withoutSeat };
  }, [students]);

  const rows = useMemo(() => {
    const out: (WslhStudent & { effectiveSeat: number })[][] = [];
    for (let i = 0; i < seated.length; i += cols) {
      out.push(seated.slice(i, i + cols));
    }
    return out;
  }, [cols, seated]);

  const displayedRows = useMemo(() => {
    if (perspective === 'teacher') return rows;
    return [...rows].reverse().map((r) => [...r].reverse());
  }, [perspective, rows]);

  const pickedStudent = useMemo(
    () => students.find((s) => (s._id || s.id) === pickedId) ?? null,
    [pickedId, students],
  );

  const handleTapSeat = async (st: WslhStudent) => {
    const sid = st._id || st.id || '';
    if (!sid || swapMutation.isPending) return;
    if (!pickedId) {
      triggerSelectionHaptic();
      setPickedId(sid);
      return;
    }
    if (pickedId === sid) {
      triggerLightHaptic();
      setPickedId(null);
      return;
    }
    try {
      const res = await swapMutation.mutateAsync({ studentIdA: pickedId, studentIdB: sid });
      setPickedId(null);
      setSwapFlash(true);
      setTimeout(() => setSwapFlash(false), 800);
      triggerSuccessHaptic();
      showToast(`已互换「${res.nameA}」与「${res.nameB}」座位并同步小程序`, 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '换座失败', 'error');
    }
  };

  const handleExportPdf = async () => {
    if (exportingPdf || rows.length === 0) return;
    setExportingPdf(true);
    try {
      const html = buildSeatingPrintHtml({
        className: activeClassName || '当前班级',
        perspective,
        cols,
        rows,
      });
      await exportHtmlPdfAndShare({
        html,
        dialogTitle: `${activeClassName || '班级'}座位表 · 打印版 PDF`,
      });
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '导出座位表 PDF 失败', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const podiumBar = (
    <View
      style={[
        styles.podium,
        {
          backgroundColor: isDark ? colors.surfaceElevated : colors.surfaceSoft,
          borderColor: colors.border,
          borderRadius: radii.md,
        },
      ]}>
      <SymbolIcon name="rectangle.inset.filled" size={12} color={colors.accent} />
      <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
        讲台 · 黑板（{perspective === 'teacher' ? '老师视角' : '学生后门视角'}）
      </Text>
    </View>
  );

  const cellWidth = compactFit ? Math.max(44, Math.floor(302 / cols)) : 64;

  return (
    <Sheet
      visible={visible}
      title={`教室座位表${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={() => {
        setPickedId(null);
        onClose();
      }}
      trailingLabel={pickedId ? '取消选座' : exportingPdf ? '导出中…' : '导出 PDF'}
      onTrailingPress={pickedId ? () => setPickedId(null) : () => void handleExportPdf()}>
      <View style={{ gap: spacing.md }}>
        {/* View Mode + Classroom Perspective Controls */}
        <View style={{ gap: spacing.xs }}>
          <SegmentedControl<'grid' | 'list'>
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'grid', label: '教室俯瞰' },
              { value: 'list', label: '座号清单' },
            ]}
          />
          {viewMode === 'grid' && seated.length > 0 ? (
            <View style={styles.seatingToolbar}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  setPerspective((p) => (p === 'teacher' ? 'student' : 'teacher'));
                }}
                style={({ pressed }) => [
                  styles.toolbarPill,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: colors.border,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}>
                <SymbolIcon name="arrow.up.arrow.down" size={12} color={colors.accent} />
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  {perspective === 'teacher' ? '讲台在前（点此翻转）' : '后门在前（点此翻转）'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  setCompactFit((c) => !c);
                }}
                style={({ pressed }) => [
                  styles.toolbarPill,
                  {
                    backgroundColor: compactFit ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: compactFit ? colors.accentBorder : colors.border,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}>
                <SymbolIcon
                  name={compactFit ? 'arrow.up.left.and.arrow.down.right' : 'rectangle.compress.vertical'}
                  size={12}
                  color={compactFit ? colors.accent : colors.textMuted}
                />
                <Text
                  style={[
                    typography.caption1,
                    { color: compactFit ? colors.accent : colors.textMuted, fontWeight: '600' },
                  ]}>
                  {compactFit ? '全班缩略' : '舒适视图'}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {pickedStudent ? (
          <Card variant="tinted" padding="sm">
            <View style={styles.hintRow}>
              <SymbolIcon name="arrow.left.arrow.right" size={14} color={colors.accent} />
              <Text style={[typography.footnote, { color: colors.text, flex: 1 }]}>
                已选中「{pickedStudent.name}」，点击任意其他同学即可互换座位
              </Text>
            </View>
          </Card>
        ) : null}

        {seatingQuery.isLoading && students.length === 0 ? (
          <SkeletonCard lines={5} />
        ) : seated.length === 0 ? (
          <EmptyState icon="rectangle.grid.3x2" title="暂无班级名册与座位数据" />
        ) : viewMode === 'grid' ? (
          <Card padding="sm" style={{ position: 'relative', overflow: 'hidden' }}>
            <TransferGlowOverlay active={swapFlash} />
            <View style={{ gap: spacing.sm }}>
              {perspective === 'teacher' ? podiumBar : null}

              {/* Group lane headers */}
              <ScrollView horizontal showsHorizontalScrollIndicator={!compactFit}>
                <View style={{ gap: 7, minWidth: compactFit ? 310 : Math.max(320, cols * (cellWidth + 8)) }}>
                  <View style={styles.groupHeaderRow}>
                    {Array.from({ length: Math.ceil(cols / 2) }, (_, gIdx) => (
                      <View
                        key={`grp-${gIdx}`}
                        style={[
                          styles.groupHeaderChip,
                          {
                            width: cellWidth * 2 + 6,
                            marginLeft: gIdx > 0 ? 12 : 0,
                          },
                        ]}>
                        <View
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 3,
                            backgroundColor: GROUP_PALETTE[gIdx % GROUP_PALETTE.length],
                          }}
                        />
                        <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                          第 {gIdx + 1} 组
                        </Text>
                      </View>
                    ))}
                  </View>

                  {displayedRows.map((rowItems, rIdx) => {
                    const actualRowNum =
                      perspective === 'student' ? displayedRows.length - rIdx : rIdx + 1;
                    return (
                      <View key={`r-${actualRowNum}`} style={styles.seatRow}>
                        {rowItems.map((st, cIdx) => {
                          const sid = st._id || st.id || '';
                          const isPicked = pickedId === sid;
                          const aisleGap = cIdx > 0 && cIdx % 2 === 0;
                          const grpColor = GROUP_PALETTE[Math.floor(cIdx / 2) % GROUP_PALETTE.length];
                          const pts = pointsById.get(sid);
                          const hasRisk = riskStudentIds.has(sid);

                          return (
                            <Pressable
                              key={sid}
                              accessibilityRole="button"
                              accessibilityLabel={`座号 ${st.effectiveSeat} ${st.name}`}
                              onPress={() => void handleTapSeat(st)}
                              style={({ pressed }) => [
                                styles.seatCell,
                                {
                                  width: cellWidth,
                                  marginLeft: aisleGap ? 12 : 0,
                                  borderRadius: radii.sm,
                                  backgroundColor: isPicked
                                    ? colors.accent
                                    : isDark
                                      ? colors.surfaceElevated
                                      : colors.surfaceSoft,
                                  borderColor: isPicked
                                    ? colors.accent
                                    : hasRisk
                                      ? colors.accentBorder
                                      : colors.border,
                                  opacity: pressed ? 0.8 : 1,
                                  transform: [{ scale: pressed ? 0.95 : 1 }],
                                },
                              ]}>
                              {/* Subtle top group color strip */}
                              {!isPicked ? (
                                <View
                                  style={[
                                    styles.deskTopBar,
                                    { backgroundColor: grpColor, opacity: 0.65 },
                                  ]}
                                />
                              ) : null}

                              <View style={styles.deskMetaRow}>
                                <Text
                                  numberOfLines={1}
                                  style={[
                                    typography.caption2,
                                    {
                                      fontSize: compactFit ? 9 : 10,
                                      color: isPicked ? 'rgba(255,255,255,0.82)' : colors.textDim,
                                      fontVariant: ['tabular-nums'],
                                    },
                                  ]}>
                                  {st.effectiveSeat}
                                </Text>
                                {hasRisk && !isPicked ? (
                                  <View
                                    style={{
                                      width: 5,
                                      height: 5,
                                      borderRadius: 2.5,
                                      backgroundColor: colors.accent,
                                    }}
                                  />
                                ) : typeof pts === 'number' && pts !== 0 && !compactFit ? (
                                  <Text
                                    numberOfLines={1}
                                    style={{
                                      fontSize: 9,
                                      fontWeight: '600',
                                      color: isPicked
                                        ? 'rgba(255,255,255,0.9)'
                                        : pts > 0
                                          ? colors.success
                                          : colors.accent,
                                      fontVariant: ['tabular-nums'],
                                    }}>
                                    {pts > 0 ? `+${pts}` : `${pts}`}
                                  </Text>
                                ) : null}
                              </View>

                              <Text
                                numberOfLines={1}
                                style={[
                                  compactFit ? typography.caption2 : typography.caption1,
                                  {
                                    color: isPicked ? colors.accentContrast : colors.text,
                                    fontWeight: isPicked ? '700' : '600',
                                  },
                                ]}>
                                {st.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    );
                  })}
                </View>
              </ScrollView>

              {perspective === 'student' ? podiumBar : null}

              <Text style={[typography.caption2, { color: colors.textDim, textAlign: 'center' }]}>
                点击任意两位同学互换座位 · 橙点代表重点关注学生 · 右上角可导 A4 打印版
              </Text>
            </View>
          </Card>
        ) : (
          <GroupedList variant="flat" footer="点击两名学生行可快速互换座号。">
            {seated.map((st) => {
              const sid = st._id || st.id || '';
              const isPicked = pickedId === sid;
              const pts = pointsById.get(sid);
              return (
                <Row
                  key={sid}
                  title={st.name}
                  subtitle={[
                    st.no ? `学号 #${st.no}` : null,
                    typeof pts === 'number' ? `行为积分 ${pts >= 0 ? `+${pts}` : pts}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || undefined}
                  onPress={() => void handleTapSeat(st)}
                  trailing={
                    <Pill
                      label={isPicked ? '待交换…' : `座号 ${st.effectiveSeat}`}
                      tone={isPicked ? 'accent' : 'neutral'}
                      pulseDot={isPicked}
                    />
                  }
                />
              );
            })}
          </GroupedList>
        )}

        {unseated.length > 0 ? (
          <View style={{ gap: spacing.xs }}>
            <SectionHeader title={`未分配座号（${unseated.length} · 点选可与座位互换）`} />
            <View style={styles.tagWrap}>
              {unseated.map((st) => {
                const sid = st._id || st.id || '';
                const isPicked = pickedId === sid;
                return (
                  <Pressable
                    key={sid}
                    accessibilityRole="button"
                    onPress={() => void handleTapSeat(st)}>
                    <Pill label={st.name} tone={isPicked ? 'accent' : 'neutral'} pulseDot={isPicked} />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

// === Native Module #2: Dual-Source Grade Analysis Board (万事留痕 + 智学网融合分析 · M40 Upgrade) ===

function extractExamRows(exam: {
  rows?: WslhGradeStudentRow[];
  students?: WslhGradeStudentRow[];
  records?: WslhGradeStudentRow[];
}): WslhGradeStudentRow[] {
  if (Array.isArray(exam.rows) && exam.rows.length > 0) return exam.rows;
  if (Array.isArray(exam.students) && exam.students.length > 0) return exam.students;
  if (Array.isArray(exam.records) && exam.records.length > 0) return exam.records;
  return [];
}

function rowScore(r: WslhGradeStudentRow, subject: string | null): number | null {
  if (subject && r.scores && typeof r.scores[subject] === 'number') {
    return r.scores[subject];
  }
  if (typeof r.total === 'number') return r.total;
  if (typeof r.totalScore === 'number') return r.totalScore;
  if (r.scores) {
    const vals = Object.values(r.scores).filter((v): v is number => typeof v === 'number');
    if (vals.length > 0) return vals.reduce((a, b) => a + b, 0);
  }
  return null;
}

function computeExamAvg(exam: WslhGradeImport, subject: string | null): number | null {
  const rows = extractExamRows(exam);
  const scores = rows
    .map((r) => rowScore(r, subject))
    .filter((v): v is number => v !== null && Number.isFinite(v));
  if (scores.length > 0) {
    return Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;
  }
  return typeof exam.averageTotal === 'number' ? Math.round(exam.averageTotal * 10) / 10 : null;
}

function TrendSparklineChart({
  points,
  unit = '',
}: {
  points: { label: string; value: number }[];
  unit?: string;
}) {
  const { colors, typography } = useTheme();
  if (points.length < 2) return null;

  const width = 300;
  const height = 108;
  const padX = 22;
  const padTop = 20;
  const padBottom = 24;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const vals = points.map((p) => p.value);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = Math.max(4, maxVal - minVal);
  const floor = Math.max(0, minVal - span * 0.25);
  const ceil = maxVal + span * 0.2;

  const coords = points.map((p, idx) => {
    const x = padX + (plotW * idx) / Math.max(1, points.length - 1);
    const y = padTop + plotH - ((p.value - floor) / Math.max(1, ceil - floor)) * plotH;
    return { ...p, x, y };
  });

  const polylinePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath =
    `M ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
    coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') +
    ` L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  return (
    <View style={{ alignItems: 'center' }}>
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <Line
          x1={padX}
          y1={padTop + plotH}
          x2={width - padX}
          y2={padTop + plotH}
          stroke={colors.separator}
          strokeWidth={1}
        />
        <Path d={areaPath} fill={colors.accent} fillOpacity={0.1} />
        <Polyline
          points={polylinePts}
          fill="none"
          stroke={colors.accent}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((c, idx) => (
          <React.Fragment key={`${c.label}-${idx}`}>
            <Circle cx={c.x} cy={c.y} r={3.8} fill={colors.surface} stroke={colors.accent} strokeWidth={2} />
            <SvgText
              x={c.x}
              y={Math.max(12, c.y - 8)}
              fontSize={9.5}
              fontWeight="600"
              fill={colors.text}
              textAnchor="middle">
              {`${c.value}${unit}`}
            </SvgText>
            <SvgText
              x={c.x}
              y={height - 6}
              fontSize={9}
              fill={colors.textDim}
              textAnchor="middle">
              {c.label.slice(0, 6)}
            </SvgText>
          </React.Fragment>
        ))}
      </Svg>
      <Text style={[typography.caption2, { color: colors.textDim, marginTop: -2 }]}>
        按时间由早到晚展示历次均分走势
      </Text>
    </View>
  );
}

export function WslhGradeAnalysisSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const { activeClassName } = useWslhSession();
  const router = useRouter();

  const gradesQuery = useWslhGradesQuery(visible);
  const zhixueQuery = useQuery({
    queryKey: ['zhixue-status', workspaceId],
    queryFn: () => fetchZhixueStatus(workspaceId!),
    enabled: visible && Boolean(workspaceId),
    staleTime: 2 * 60_000,
    retry: false,
  });

  const [dataSource, setDataSource] = useState<'wslh' | 'zhixue'>('wslh');
  const [selectedExamIdx, setSelectedExamIdx] = useState(0);
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [selectedZxIdx, setSelectedZxIdx] = useState(0);
  const [search, setSearch] = useState('');

  const exams = useMemo(
    () => (Array.isArray(gradesQuery.data) ? gradesQuery.data : []),
    [gradesQuery.data],
  );
  const activeExam = exams[selectedExamIdx] ?? exams[0] ?? null;
  const prevExam = exams[selectedExamIdx + 1] ?? null;

  const zxSnapshots = useMemo(
    () => zhixueQuery.data?.snapshots ?? [],
    [zhixueQuery.data?.snapshots],
  );
  const activeZxSnap = zxSnapshots[selectedZxIdx] ?? zxSnapshots[0] ?? null;

  const subjects = useMemo(() => {
    if (!activeExam) return [];
    if (Array.isArray(activeExam.subjects) && activeExam.subjects.length > 0) {
      return activeExam.subjects;
    }
    const rows = extractExamRows(activeExam);
    const keys = new Set<string>();
    for (const r of rows.slice(0, 10)) {
      if (r.scores && typeof r.scores === 'object') {
        Object.keys(r.scores).forEach((k) => keys.add(k));
      }
    }
    return Array.from(keys);
  }, [activeExam]);

  const effectiveSubject =
    selectedSubject && subjects.includes(selectedSubject) ? selectedSubject : null;

  const trendPoints = useMemo(() => {
    return [...exams]
      .slice(0, 6)
      .reverse()
      .map((ex, i) => ({
        label: ex.title || ex.examName || `测验${i + 1}`,
        value: computeExamAvg(ex, effectiveSubject) ?? 0,
      }))
      .filter((p) => p.value > 0);
  }, [effectiveSubject, exams]);

  const analyzed = useMemo(() => {
    if (!activeExam) {
      return {
        rows: [] as { name: string; studentId?: string; score: number; delta: number | null }[],
        avg: 0,
        max: 0,
        min: 0,
        passRate: null as number | null,
        buckets: [] as { label: string; count: number; ratio: number }[],
        risers: [] as { name: string; delta: number; score: number }[],
        drops: [] as { name: string; delta: number; score: number }[],
      };
    }

    const prevMap = new Map<string, number>();
    if (prevExam) {
      for (const pr of extractExamRows(prevExam)) {
        const ps = rowScore(pr, effectiveSubject);
        const key = pr.studentId || pr.studentName || pr.name;
        if (key && ps !== null && Number.isFinite(ps)) {
          prevMap.set(key, ps);
        }
      }
    }

    const rawRows = extractExamRows(activeExam);
    const scored: { name: string; studentId?: string; score: number; delta: number | null }[] = [];
    for (const r of rawRows) {
      const s = rowScore(r, effectiveSubject);
      if (s !== null && Number.isFinite(s)) {
        const name = r.studentName || r.name || '学生';
        const prevVal = (r.studentId && prevMap.get(r.studentId)) ?? prevMap.get(name);
        scored.push({
          name,
          studentId: r.studentId,
          score: s,
          delta: typeof prevVal === 'number' ? Math.round((s - prevVal) * 10) / 10 : null,
        });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    const count = scored.length;
    const avg =
      count > 0
        ? Math.round((scored.reduce((acc, cur) => acc + cur.score, 0) / count) * 10) / 10
        : Math.round((activeExam.averageTotal ?? 0) * 10) / 10;
    const max = count > 0 ? scored[0].score : (activeExam.maxTotal ?? 0);
    const min = count > 0 ? scored[count - 1].score : (activeExam.minTotal ?? 0);

    const full =
      (effectiveSubject && activeExam.fullMarks?.[effectiveSubject]) ||
      (max > 100 ? Math.ceil(max / 50) * 50 : 100);
    const passCount = scored.filter((item) => full > 0 && item.score / full >= 0.6).length;
    const passRate =
      count > 0
        ? Math.round((passCount / count) * 100)
        : typeof activeExam.passRate === 'number'
          ? Math.round(activeExam.passRate)
          : null;

    const bands = [
      { label: '优秀 (≥85%)', minRatio: 0.85, maxRatio: 2 },
      { label: '良好 (70–84%)', minRatio: 0.7, maxRatio: 0.85 },
      { label: '及格 (60–69%)', minRatio: 0.6, maxRatio: 0.7 },
      { label: '待提升 (<60%)', minRatio: -1, maxRatio: 0.6 },
    ];
    const buckets = bands.map((b) => {
      const n = scored.filter((item) => {
        const ratio = full > 0 ? item.score / full : 0;
        return ratio >= b.minRatio && ratio < b.maxRatio;
      }).length;
      return { label: b.label, count: n, ratio: count > 0 ? n / count : 0 };
    });

    const withDelta = scored.filter((r): r is typeof r & { delta: number } => r.delta !== null);
    const risers = [...withDelta]
      .filter((r) => r.delta > 0)
      .sort((a, b) => b.delta - a.delta)
      .slice(0, 3);
    const drops = [...withDelta]
      .filter((r) => r.delta < 0)
      .sort((a, b) => a.delta - b.delta)
      .slice(0, 3);

    return { rows: scored, avg, max, min, passRate, buckets, risers, drops };
  }, [activeExam, effectiveSubject, prevExam]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return analyzed.rows.filter((r) => !q || r.name.toLowerCase().includes(q));
  }, [analyzed.rows, search]);

  const openAiDiagnosis = (prompt: string) => {
    triggerLightHaptic();
    onClose();
    router.push({ pathname: '/chat', params: { prompt } } as unknown as Href);
  };

  return (
    <Sheet
      visible={visible}
      title={`成绩与学情分析${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={onClose}>
      <View style={{ gap: spacing.md }}>
        {/* Dual-Source Switcher: Wslh Exams <-> Zhixue Homework Analytics */}
        <SegmentedControl<'wslh' | 'zhixue'>
          value={dataSource}
          onChange={setDataSource}
          options={[
            { value: 'wslh', label: '万事留痕考试', badge: exams.length },
            { value: 'zhixue', label: '智学网学情', badge: zxSnapshots.length },
          ]}
        />

        {dataSource === 'zhixue' ? (
          zhixueQuery.isLoading ? (
            <SkeletonCard lines={4} />
          ) : !activeZxSnap ? (
            <EmptyState
              icon="chart.bar.doc.horizontal"
              title="尚未同步智学网学情快照"
              message="绑定并抓取一次智学网班级作业学情后，这里会自动展示得分率走势、薄弱知识点与重点关注名单。"
              actionLabel="前往智学网直连"
              onAction={() => {
                onClose();
                router.push('/zhixue' as Href);
              }}
            />
          ) : (
            <View style={{ gap: spacing.md }}>
              {zxSnapshots.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipRow}>
                  {zxSnapshots.map((sn, idx) => {
                    const active = idx === selectedZxIdx;
                    return (
                      <Pressable
                        key={sn.snapshot_key}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerSelectionHaptic();
                          setSelectedZxIdx(idx);
                        }}
                        style={[
                          styles.chip,
                          {
                            borderRadius: radii.md,
                            backgroundColor: active ? colors.text : colors.surfaceSoft,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption1,
                            { color: active ? colors.canvas : colors.textMuted, fontWeight: '600' },
                          ]}>
                          {sn.class_name} · {sn.subject_name} ({sn.month})
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}

              <View
                style={[
                  styles.metricRow,
                  { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
                ]}>
                <View style={styles.metricCell}>
                  <Text style={[typography.title2, { color: colors.accent, fontWeight: '700' }]}>
                    {typeof activeZxSnap.avg_score_rate === 'number'
                      ? `${Math.round(activeZxSnap.avg_score_rate)}%`
                      : '—'}
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>平均得分率</Text>
                </View>
                <View style={[styles.divider, { backgroundColor: colors.separator }]} />
                <View style={styles.metricCell}>
                  <Text style={[typography.title2, { color: colors.text, fontWeight: '700' }]}>
                    {activeZxSnap.reports_count}
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>作业份数</Text>
                </View>
                <View style={[styles.divider, { backgroundColor: colors.separator }]} />
                <View style={styles.metricCell}>
                  <Text
                    style={[
                      typography.title2,
                      {
                        color:
                          activeZxSnap.tiers.attention_under_60 > 0 ? colors.accent : colors.text,
                        fontWeight: '700',
                      },
                    ]}>
                    {activeZxSnap.tiers.attention_under_60}
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textMuted }]}>待提升(&lt;60%)</Text>
                </View>
              </View>

              {/* Zhixue 4-tier visual distribution */}
              <Card>
                <View style={{ gap: spacing.sm }}>
                  <SectionHeader title="智学网四分层分布" />
                  {[
                    { label: '优秀 (≥85%)', count: activeZxSnap.tiers.excellent_85_plus, alert: false },
                    { label: '良好 (70–84%)', count: activeZxSnap.tiers.good_70_84, alert: false },
                    { label: '及格 (60–69%)', count: activeZxSnap.tiers.pass_60_69, alert: false },
                    { label: '重点关注 (<60%)', count: activeZxSnap.tiers.attention_under_60, alert: true },
                  ].map((b) => {
                    const total = Math.max(1, activeZxSnap.students_count);
                    const pct = Math.round((b.count / total) * 100);
                    return (
                      <View key={b.label} style={{ gap: 4 }}>
                        <View style={styles.barHeader}>
                          <Text style={[typography.caption1, { color: colors.textMuted }]}>
                            {b.label}
                          </Text>
                          <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                            {b.count} 人（{pct}%）
                          </Text>
                        </View>
                        <View style={[styles.barTrack, { backgroundColor: colors.surfaceSoft }]}>
                          <View
                            style={[
                              styles.barFill,
                              {
                                width: `${Math.max(b.count > 0 ? 4 : 0, pct)}%`,
                                backgroundColor: b.alert ? colors.accent : colors.text,
                              },
                            ]}
                          />
                        </View>
                      </View>
                    );
                  })}
                </View>
              </Card>

              {activeZxSnap.weak_points.length > 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <SectionHeader title="薄弱作业与高错题预警" />
                  <GroupedList variant="flat">
                    {activeZxSnap.weak_points.slice(0, 5).map((wp, idx) => (
                      <Row
                        key={`${wp.title}-${idx}`}
                        title={wp.title}
                        subtitle={
                          wp.sampleStudents.length > 0
                            ? `需重点巩固：${wp.sampleStudents.slice(0, 3).join('、')}`
                            : `${wp.lowCount} 人得分率低于 65%`
                        }
                        icon="exclamationmark.triangle"
                        iconTone="accent"
                        trailing={
                          <Pill
                            label={
                              typeof wp.avgScoreRate === 'number' ? `${wp.avgScoreRate}%` : '薄弱'
                            }
                            tone="accent"
                          />
                        }
                      />
                    ))}
                  </GroupedList>
                </View>
              ) : null}

              {activeZxSnap.focus_students.length > 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <SectionHeader title="需优先辅导学生" />
                  <GroupedList variant="flat">
                    {activeZxSnap.focus_students.slice(0, 6).map((st) => (
                      <Row
                        key={st.name}
                        title={st.name}
                        subtitle={`统计 ${st.count} 次作业平均得分率`}
                        trailing={<Pill label={`${st.rate}%`} tone="accent" />}
                      />
                    ))}
                  </GroupedList>
                </View>
              ) : null}

              <Button
                title="让 AI 基于智学网薄弱点生成分层巩固卷"
                icon="sparkles"
                variant="accent"
                fullWidth
                onPress={() =>
                  openAiDiagnosis(
                    `请读取智学网「${activeZxSnap.class_name} ${activeZxSnap.subject_name}（${activeZxSnap.month}）」最新学情报告，帮我生成一份带参考答案的分层错题巩固 Word 试卷（基础巩固 + 拔高拓展）和课堂讲评重点。`,
                  )
                }
              />
            </View>
          )
        ) : gradesQuery.isLoading ? (
          <SkeletonCard lines={4} />
        ) : exams.length === 0 ? (
          <EmptyState
            icon="chart.bar.xaxis"
            title="暂无已导入的万事留痕成绩表"
            message="在万事留痕小程序导入考试成绩，或切到上方「智学网学情」查看已同步的班级作业分析。"
          />
        ) : (
          <View style={{ gap: spacing.md }}>
            {/* Exam picker chips */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}>
              {exams.map((ex, idx) => {
                const active = idx === selectedExamIdx;
                const label = ex.title || ex.examName || `考试 ${idx + 1}`;
                return (
                  <Pressable
                    key={ex._id || ex.id || ex.importId || String(idx)}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setSelectedExamIdx(idx);
                      setSelectedSubject(null);
                    }}
                    style={[
                      styles.chip,
                      {
                        borderRadius: radii.md,
                        backgroundColor: active ? colors.text : colors.surfaceSoft,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: active ? colors.canvas : colors.textMuted, fontWeight: '600' },
                      ]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Subject filter chips */}
            {subjects.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setSelectedSubject(null);
                  }}
                  style={[
                    styles.chip,
                    {
                      borderRadius: radii.sm,
                      backgroundColor: !effectiveSubject ? colors.accent : colors.surfaceSoft,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      { color: !effectiveSubject ? '#FFFFFF' : colors.textMuted, fontWeight: '600' },
                    ]}>
                    总分
                  </Text>
                </Pressable>
                {subjects.map((sub) => {
                  const active = effectiveSubject === sub;
                  return (
                    <Pressable
                      key={sub}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerSelectionHaptic();
                        setSelectedSubject(sub);
                      }}
                      style={[
                        styles.chip,
                        {
                          borderRadius: radii.sm,
                          backgroundColor: active ? colors.accent : colors.surfaceSoft,
                        },
                      ]}>
                      <Text
                        style={[
                          typography.caption1,
                          { color: active ? '#FFFFFF' : colors.textMuted, fontWeight: '600' },
                        ]}>
                        {sub}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {/* Metric strip */}
            <View
              style={[
                styles.metricRow,
                { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
              ]}>
              <View style={styles.metricCell}>
                <RollingNumber
                  value={analyzed.rows.length || activeExam?.studentCount || 0}
                  lineHeight={24}
                  style={{ ...typography.title2, color: colors.text, fontWeight: '700' }}
                />
                <Text style={[typography.caption1, { color: colors.textMuted }]}>参考人数</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <Text style={[typography.title2, { color: colors.accent, fontWeight: '700' }]}>
                  {analyzed.avg}
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>班级均分</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <Text style={[typography.title2, { color: colors.text, fontWeight: '700' }]}>
                  {analyzed.max}
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>最高分</Text>
              </View>
              {analyzed.passRate !== null ? (
                <>
                  <View style={[styles.divider, { backgroundColor: colors.separator }]} />
                  <View style={styles.metricCell}>
                    <Text style={[typography.title2, { color: colors.text, fontWeight: '700' }]}>
                      {analyzed.passRate}%
                    </Text>
                    <Text style={[typography.caption1, { color: colors.textMuted }]}>及格率</Text>
                  </View>
                </>
              ) : null}
            </View>

            {/* Multi-Exam SVG Trend Sparkline */}
            {trendPoints.length >= 2 ? (
              <Card>
                <View style={{ gap: spacing.xs }}>
                  <SectionHeader
                    title={`历次均分走势${effectiveSubject ? ` · ${effectiveSubject}` : ''}`}
                  />
                  <TrendSparklineChart points={trendPoints} />
                </View>
              </Card>
            ) : null}

            {/* Progress & Drop Highlights (when >=2 exams exist) */}
            {analyzed.risers.length > 0 || analyzed.drops.length > 0 ? (
              <View style={styles.deltaSplitRow}>
                {analyzed.risers.length > 0 ? (
                  <Card padding="sm" style={{ flex: 1 }}>
                    <View style={{ gap: 6 }}>
                      <Text style={[typography.caption1, { color: colors.success, fontWeight: '700' }]}>
                        ↑ 进步最快
                      </Text>
                      {analyzed.risers.map((r) => (
                        <View key={`up-${r.name}`} style={styles.deltaLine}>
                          <Text numberOfLines={1} style={[typography.footnote, { color: colors.text, flex: 1 }]}>
                            {r.name}
                          </Text>
                          <Text style={[typography.caption1, { color: colors.success, fontWeight: '700' }]}>
                            +{r.delta}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </Card>
                ) : null}
                {analyzed.drops.length > 0 ? (
                  <Card padding="sm" style={{ flex: 1 }}>
                    <View style={{ gap: 6 }}>
                      <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                        ↓ 退步关注
                      </Text>
                      {analyzed.drops.map((r) => (
                        <View key={`dn-${r.name}`} style={styles.deltaLine}>
                          <Text numberOfLines={1} style={[typography.footnote, { color: colors.text, flex: 1 }]}>
                            {r.name}
                          </Text>
                          <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                            {r.delta}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </Card>
                ) : null}
              </View>
            ) : null}

            {/* Action Buttons: Copy anonymized summary + 1-tap AI Layered Plan */}
            {activeExam ? (
              <View style={{ gap: spacing.xs }}>
                <Button
                  title="让 AI 生成分层讲评与巩固卷"
                  icon="sparkles"
                  variant="accent"
                  size="sm"
                  fullWidth
                  onPress={() =>
                    openAiDiagnosis(
                      `请结合「${activeClassName || '本班'}」本次「${activeExam.title || activeExam.examName || '阶段测验'}${effectiveSubject ? ` · ${effectiveSubject}` : ''}」成绩情况（参考 ${analyzed.rows.length} 人、均分 ${analyzed.avg}、最高 ${analyzed.max}、及格率 ${analyzed.passRate ?? '未知'}%），帮我起草一份针对性的分层试卷讲评教案与待提升学生谈心提纲。`,
                    )
                  }
                />
                <Button
                  title="复制班级概况发群（隐藏个人分数）"
                  icon="doc.on.doc"
                  variant="secondary"
                  size="sm"
                  fullWidth
                  onPress={() => {
                    const text = formatGradeSummaryGroupNotice({
                      className: activeClassName,
                      examTitle: `${activeExam.title || activeExam.examName || '阶段测验'}${effectiveSubject ? ` · ${effectiveSubject}` : ''}`,
                      date: activeExam.examDate || activeExam.date,
                      studentCount: analyzed.rows.length || activeExam.studentCount || 0,
                      averageTotal: Number.isFinite(Number(analyzed.avg))
                        ? Number(analyzed.avg)
                        : activeExam.averageTotal,
                      maxTotal: Number.isFinite(Number(analyzed.max))
                        ? Number(analyzed.max)
                        : activeExam.maxTotal,
                      passRate: activeExam.passRate,
                      excellentRate: activeExam.excellentRate,
                    });
                    void copyTextToClipboard(text).then((ok) => {
                      if (ok) {
                        triggerSuccessHaptic();
                        showToast('已复制脱敏班级成绩概况，可直接粘贴发群', 'success');
                      }
                    });
                  }}
                />
              </View>
            ) : null}

            {/* 4-Band Distribution */}
            {analyzed.rows.length > 0 ? (
              <Card>
                <View style={{ gap: spacing.sm }}>
                  <SectionHeader title="分数段分布" />
                  {analyzed.buckets.map((b, idx) => (
                    <View key={b.label} style={{ gap: 4 }}>
                      <View style={styles.barHeader}>
                        <Text style={[typography.caption1, { color: colors.textMuted }]}>
                          {b.label}
                        </Text>
                        <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                          {b.count} 人（{Math.round(b.ratio * 100)}%）
                        </Text>
                      </View>
                      <View style={[styles.barTrack, { backgroundColor: colors.surfaceSoft }]}>
                        <View
                          style={[
                            styles.barFill,
                            {
                              width: `${Math.max(b.count > 0 ? 4 : 0, Math.round(b.ratio * 100))}%`,
                              backgroundColor: idx === 3 ? colors.accent : colors.text,
                            },
                          ]}
                        />
                      </View>
                    </View>
                  ))}
                </View>
              </Card>
            ) : null}

            {/* Student Score Ranking with Delta */}
            {analyzed.rows.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={`学生成绩榜单（${filteredRows.length}）`} />
                <SearchField value={search} onChangeText={setSearch} placeholder="搜索学生姓名" />
                <GroupedList variant="flat">
                  {filteredRows.slice(0, 60).map((r, idx) => (
                    <Row
                      key={`${r.studentId || r.name}-${idx}`}
                      title={`${idx + 1}. ${r.name}`}
                      subtitle={
                        r.delta !== null && r.delta !== 0
                          ? `较上次 ${r.delta > 0 ? `+${r.delta}` : r.delta} 分`
                          : undefined
                      }
                      trailing={<Pill label={`${r.score} 分`} tone={idx < 5 ? 'accent' : 'neutral'} />}
                      chevron={Boolean(r.studentId)}
                      onPress={
                        r.studentId
                          ? () => {
                              onClose();
                              router.push(`/student/${encodeURIComponent(`wslh:${r.studentId}`)}` as Href);
                            }
                          : undefined
                      }
                    />
                  ))}
                </GroupedList>
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  seatingToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  toolbarPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  podium: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  groupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 2,
  },
  groupHeaderChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  seatRow: {
    flexDirection: 'row',
    gap: 6,
  },
  seatCell: {
    paddingTop: 7,
    paddingBottom: 7,
    paddingHorizontal: 5,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    alignItems: 'center',
    gap: 3,
    overflow: 'hidden',
    position: 'relative',
  },
  deskTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2.5,
  },
  deskMetaRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chipRow: {
    gap: 6,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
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
  deltaSplitRow: {
    flexDirection: 'row',
    gap: 10,
  },
  deltaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  barHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  barTrack: {
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
});
