import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  useWslhGradesQuery,
  useWslhSeatingQuery,
  useWslhStudentsQuery,
  useWslhSwapSeatMutation,
} from '@/api/wslh/queries';
import type { WslhGradeStudentRow, WslhStudent } from '@/api/wslh/types';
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
import { copyTextToClipboard, formatGradeSummaryGroupNotice } from '@/utils/copyTemplates';

// === Native Module #1: Smart Seating Chart (智能座位表) ===

export function WslhSeatingSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassName } = useWslhSession();

  const seatingQuery = useWslhSeatingQuery(visible);
  const studentsQuery = useWslhStudentsQuery(visible);
  const swapMutation = useWslhSwapSeatMutation();

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [swapFlash, setSwapFlash] = useState(false);

  const students = useMemo<WslhStudent[]>(() => {
    if (Array.isArray(seatingQuery.data?.students) && seatingQuery.data.students.length > 0) {
      return seatingQuery.data.students;
    }
    return Array.isArray(studentsQuery.data) ? studentsQuery.data : [];
  }, [seatingQuery.data?.students, studentsQuery.data]);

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
    // Fallback: if no seats assigned yet, arrange sequentially by student no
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

  return (
    <Sheet
      visible={visible}
      title={`智能座位表${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={() => {
        setPickedId(null);
        onClose();
      }}
      trailingLabel={pickedId ? '取消选座' : undefined}
      onTrailingPress={pickedId ? () => setPickedId(null) : undefined}>
      <View style={{ gap: spacing.md }}>
        <SegmentedControl<'grid' | 'list'>
          value={viewMode}
          onChange={setViewMode}
          options={[
            { value: 'grid', label: '教室网格' },
            { value: 'list', label: '座号清单' },
          ]}
        />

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
              {/* Blackboard / Podium */}
              <View
                style={[
                  styles.podium,
                  { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
                ]}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                  讲台 · 前排（{cols} 列 · 点击两名学生即可换座）
                </Text>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ gap: 6, minWidth: Math.max(310, cols * 60) }}>
                  {rows.map((rowItems, rIdx) => (
                    <View key={`r-${rIdx}`} style={styles.seatRow}>
                      {rowItems.map((st, cIdx) => {
                        const sid = st._id || st.id || '';
                        const isPicked = pickedId === sid;
                        const aisleGap = cIdx > 0 && cIdx % 2 === 0;
                        return (
                          <Pressable
                            key={sid}
                            accessibilityRole="button"
                            accessibilityLabel={`座号 ${st.effectiveSeat} ${st.name}`}
                            onPress={() => void handleTapSeat(st)}
                            style={({ pressed }) => [
                              styles.seatCell,
                              {
                                marginLeft: aisleGap ? 10 : 0,
                                borderRadius: radii.sm,
                                backgroundColor: isPicked
                                  ? colors.accent
                                  : colors.surfaceSoft,
                                borderColor: isPicked ? colors.accent : colors.border,
                                opacity: pressed ? 0.8 : 1,
                              },
                            ]}>
                            <Text
                              numberOfLines={1}
                              style={[
                                typography.caption2,
                                {
                                  color: isPicked
                                    ? 'rgba(255,255,255,0.82)'
                                    : colors.textDim,
                                },
                              ]}>
                              {st.effectiveSeat}
                            </Text>
                            <Text
                              numberOfLines={1}
                              style={[
                                typography.caption1,
                                {
                                  color: isPicked ? colors.accentContrast : colors.text,
                                  fontWeight: isPicked ? '700' : '500',
                                },
                              ]}>
                              {st.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>
              </ScrollView>
            </View>
          </Card>
        ) : (
          <GroupedList variant="flat" footer="点击两名学生行可快速互换座号。">
            {seated.map((st) => {
              const sid = st._id || st.id || '';
              const isPicked = pickedId === sid;
              return (
                <Row
                  key={sid}
                  title={st.name}
                  subtitle={st.no ? `学号 #${st.no}` : undefined}
                  onPress={() => void handleTapSeat(st)}
                  trailing={
                    <Pill
                      label={isPicked ? '待交换…' : `座号 ${st.effectiveSeat}`}
                      tone={isPicked ? 'accent' : 'neutral'}
                      dot={isPicked}
                    />
                  }
                />
              );
            })}
          </GroupedList>
        )}

        {unseated.length > 0 ? (
          <View style={{ gap: spacing.xs }}>
            <SectionHeader title={`未分配座号（${unseated.length}）`} />
            <View style={styles.tagWrap}>
              {unseated.map((st) => (
                <Pill key={st._id || st.id} label={st.name} tone="neutral" />
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

// === Native Module #2: Grade Analysis Board (成绩分析看板) ===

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

export function WslhGradeAnalysisSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { activeClassName } = useWslhSession();
  const router = useRouter();

  const gradesQuery = useWslhGradesQuery(visible);
  const [selectedExamIdx, setSelectedExamIdx] = useState(0);
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const exams = useMemo(
    () => (Array.isArray(gradesQuery.data) ? gradesQuery.data : []),
    [gradesQuery.data],
  );
  const activeExam = exams[selectedExamIdx] ?? exams[0] ?? null;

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

  const analyzed = useMemo(() => {
    if (!activeExam) {
      return { rows: [] as { name: string; studentId?: string; score: number }[], avg: 0, max: 0, min: 0, buckets: [] as { label: string; count: number; ratio: number }[] };
    }
    const rawRows = extractExamRows(activeExam);
    const scored: { name: string; studentId?: string; score: number }[] = [];
    for (const r of rawRows) {
      const s = rowScore(r, effectiveSubject);
      if (s !== null && Number.isFinite(s)) {
        scored.push({
          name: r.studentName || r.name || '学生',
          studentId: r.studentId,
          score: s,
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

    // 4-band distribution relative to full mark or observed max
    const full =
      (effectiveSubject && activeExam.fullMarks?.[effectiveSubject]) ||
      (max > 100 ? Math.ceil(max / 50) * 50 : 100);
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

    return { rows: scored, avg, max, min, buckets };
  }, [activeExam, effectiveSubject]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return analyzed.rows.filter((r) => !q || r.name.toLowerCase().includes(q));
  }, [analyzed.rows, search]);

  return (
    <Sheet
      visible={visible}
      title={`成绩分析看板${activeClassName ? ` · ${activeClassName}` : ''}`}
      onClose={onClose}>
      {gradesQuery.isLoading ? (
        <SkeletonCard lines={4} />
      ) : exams.length === 0 ? (
        <EmptyState
          icon="chart.bar.xaxis"
          title="暂无已导入的成绩表"
          message="在万事留痕小程序或桌面端导入一次考试成绩后，此处将自动呈现班级均分、分段分布与个人排行。"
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
          </View>

          {/* Editorial Monochrome + Accent Distribution Bars */}
          {activeExam ? (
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
                  averageTotal: Number.isFinite(Number(analyzed.avg)) ? Number(analyzed.avg) : activeExam.averageTotal,
                  maxTotal: Number.isFinite(Number(analyzed.max)) ? Number(analyzed.max) : activeExam.maxTotal,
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
          ) : null}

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

          {/* Student Score Ranking */}
          {analyzed.rows.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title={`学生成绩榜单（${filteredRows.length}）`} />
              <SearchField value={search} onChangeText={setSearch} placeholder="搜索学生姓名" />
              <GroupedList variant="flat">
                {filteredRows.slice(0, 60).map((r, idx) => (
                  <Row
                    key={`${r.studentId || r.name}-${idx}`}
                    title={`${idx + 1}. ${r.name}`}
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
    </Sheet>
  );
}

const styles = StyleSheet.create({
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  podium: {
    paddingVertical: 7,
    alignItems: 'center',
  },
  seatRow: {
    flexDirection: 'row',
    gap: 6,
  },
  seatCell: {
    width: 56,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    gap: 2,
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
