// M59: EduPi Original Warm-Paper Editorial Classroom Telemetry & Multi-Level Standard Scorecard
// 100% grounded in real audio acoustics + real transcript (ZERO fabricated camera/eye-tracking numbers!).
// Visualizations (Original EduPi Editorial Design System):
//   0. 本校/集团课堂评价标准逐项达标卡（支持一级维度 + 可展开二级指标逐项细节分与等级徽章）
//   1. 课堂时间分配胶片泳道（带四分刻度尺）
//   2. PTA 教学过程活动轨迹
//   3. 学习行为与知识留存率（双区横向分层留存条）
//   4. 讲授语速仪与课堂流程重构三阶徽章
//   5. 新课标与核心素养落实
//   6. 提问有效性深度分析（火柴梗时间轴 + 布鲁姆认知卡阵 + IRE / 4MAT / 教师理答堆叠分段条）
//   7. 弗兰德斯 5 维互动分析（常模标尺对比条 + 极坐标轮廓）
//   8. S-T 师生互动轨迹 & Rt-Ch 教学模式落点
//   9. 真实课堂全量提问清单（点 [MM:SS] 直接跳转回听）

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import type { ClassroomTeachingAnalysis } from '@/api';
import { useTheme } from '@/theme';
import { Card, Pill, SectionHeader, SymbolIcon, triggerLightHaptic, triggerSelectionHaptic } from '@/ui';

interface ClassroomAnalyticsChartsProps {
  analysis: ClassroomTeachingAnalysis | null | undefined;
  onJumpToTimeLabel?: (timeLabel: string) => void;
  onOpenStandards?: () => void;
  onRescoreWithStandards?: () => void;
  isRescoring?: boolean;
  activeStandardsCount?: number;
}

function num(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function fmtMinSec(sec: number): string {
  const s = Math.max(0, Math.round(num(sec, 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r}秒`;
  return r > 0 ? `${m}分${r}秒` : `${m}分钟`;
}

function fmtTimestampFromMin(minFloat: number): string {
  const totalSec = Math.max(0, Math.round(num(minFloat, 0) * 60));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const RT_CH_QUADRANT_INFO = {
  dialogue: {
    label: '对话型',
    rule: '0.3 < Rt < 0.7 且 Ch ≥ 0.4',
    desc: '师生高频交替对话，互动转换节奏紧凑，利于思维碰撞。',
  },
  mixed: {
    label: '混合型',
    rule: '0.3 < Rt < 0.7 且 Ch < 0.4',
    desc: '教师讲授与学生活动块状交替，兼顾知识传递与巩固。',
  },
  practice: {
    label: '练习型',
    rule: 'Rt ≤ 0.3',
    desc: '以学生自主探究、演算或小组活动为主，教师侧重巡视引导。',
  },
  lecture: {
    label: '讲授型',
    rule: 'Rt ≥ 0.7',
    desc: '以教师系统讲授为主导，适合概念导入或知识框架串讲。',
  },
} as const;
type RtChQuadrantKey = keyof typeof RT_CH_QUADRANT_INFO;

/** EduPi Editorial Proportional Stacked Segment Bar (replaces repetitive donuts) */
function StackedSegmentTelemetry({
  title,
  totalLabel,
  items,
  trackBg,
  textColor,
  mutedColor,
  chipBg,
}: {
  title: string;
  totalLabel: string;
  items: { key: string; label: string; count: number; color: string }[];
  trackBg: string;
  textColor: string;
  mutedColor: string;
  chipBg: string;
}) {
  const total = items.reduce((s, x) => s + x.count, 0);
  const nonZero = items.filter((x) => x.count > 0);
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.rowBetween}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: textColor }}>{title}</Text>
        <Text style={{ fontSize: 11, color: mutedColor, fontVariant: ['tabular-nums'] }}>
          {totalLabel}
        </Text>
      </View>

      {/* Proportional horizontal stacked pill bar */}
      <View style={[styles.stackBarWrap, { backgroundColor: trackBg }]}>
        {total > 0
          ? nonZero.map((seg, idx) => (
              <View
                key={seg.key}
                style={{
                  flex: seg.count,
                  height: '100%',
                  backgroundColor: seg.color,
                  marginRight: idx < nonZero.length - 1 ? 2 : 0,
                }}
              />
            ))
          : null}
      </View>

      {/* Crisp 2-column editorial legend */}
      <View style={styles.legendGrid}>
        {items.map((seg) => {
          const pct = total > 0 ? Math.round((seg.count / total) * 100) : 0;
          return (
            <View key={seg.key} style={[styles.legendTile, { backgroundColor: chipBg }]}>
              <View style={[styles.legendSwatch, { backgroundColor: seg.color }]} />
              <Text numberOfLines={1} style={{ fontSize: 11.5, color: textColor, flex: 1 }}>
                {seg.label}
              </Text>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: mutedColor, fontVariant: ['tabular-nums'] }}>
                {seg.count}次·{pct}%
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function ClassroomAnalyticsCharts({
  analysis,
  onJumpToTimeLabel,
  onOpenStandards,
  onRescoreWithStandards,
  isRescoring = false,
  activeStandardsCount = 0,
}: ClassroomAnalyticsChartsProps) {
  const { chartPalette, colors, isDark, isPiPlanet, radii, spacing, typography } = useTheme();
  const [expandedDims, setExpandedDims] = useState<Record<string, boolean>>({});
  const [selectedPulseIdx, setSelectedPulseIdx] = useState<number | null>(null);
  const [radarFocus, setRadarFocus] = useState<'both' | 'actual' | 'norm'>('both');
  const [selectedAxisCode, setSelectedAxisCode] = useState<string | null>(null);
  const [selectedQuadrant, setSelectedQuadrant] = useState<RtChQuadrantKey | null>(null);

  if (!analysis || (!analysis.time_distribution && !analysis.speech_metrics && !analysis.question_analysis)) {
    return (
      <Card variant="soft" padding="lg">
        <View style={{ alignItems: 'center', gap: 8, paddingVertical: 14 }}>
          <SymbolIcon name="chart.bar.xaxis" size={26} color={colors.textDim} />
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
            暂未生成全维度课堂分析
          </Text>
          <Text style={[typography.caption1, { color: colors.textMuted, textAlign: 'center' }]}>
            云端后台完成转写后，将自动生成教学活动轨迹、学习留存分布、提问分析、弗兰德斯常模对比、S-T 象限与本校评价标准打分。
          </Text>
          {onOpenStandards ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                onOpenStandards();
              }}
              style={[
                styles.stdQuickBtn,
                { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder, borderRadius: radii.pill },
              ]}>
              <SymbolIcon name="sparkles" size={12} color={colors.accent} />
              <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                {activeStandardsCount > 0
                  ? `已启用 ${activeStandardsCount} 项校本评价标准 · 管理`
                  : '导入学校 / 集团课堂评价标准'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </Card>
    );
  }

  const td = analysis.time_distribution;
  const sm = analysis.speech_metrics;
  const qa = analysis.question_analysis;
  const bt = analysis.behavior_timeline ?? [];
  const pta = analysis.pta_model ?? [];
  const lp = analysis.learning_pyramid;
  const ca = analysis.curriculum_alignment;
  const pr = analysis.process_reconstruction;
  const fl = analysis.flanders;
  const st = analysis.st_rt_ch;
  const stdEvals = analysis.standard_evaluations ?? [];
  const suggestions = analysis.interaction_suggestions ?? [];

  // Unified theme chart palette (Pigou-aligned semantic series tokens)
  const trackBg = chartPalette.track;
  const gridStroke = chartPalette.grid;
  const terracotta = chartPalette.terracotta;
  const pine = chartPalette.pine;
  const slate = chartPalette.slate;
  const ochre = chartPalette.ochre;
  const plum = chartPalette.plum;
  const teal = chartPalette.teal;
  const warmGray = chartPalette.warmGray;

  const maxSegEndMin = Math.max(
    0,
    ...bt.flatMap((l) => (Array.isArray(l.segments) ? l.segments.map((s) => num(s.end_min, 0)) : [])),
    ...pta.flatMap((l) => (Array.isArray(l.segments) ? l.segments.map((s) => num(s.end_min, 0)) : [])),
  );
  const durationMinFloat = num(sm?.duration_sec, 0) > 0 ? num(sm?.duration_sec, 0) / 60 : 10;
  const totalMin = Math.max(1, durationMinFloat, maxSegEndMin);
  const totalMinLabel = Math.max(1, Math.round(totalMin));

  // Bloom counts
  const bloomItems = qa
    ? [
        { key: 'remember', label: '记忆', count: qa.bloom_counts?.remember || 0, color: slate, tier: 'low' as const },
        { key: 'understand', label: '理解', count: qa.bloom_counts?.understand || 0, color: teal, tier: 'low' as const },
        { key: 'apply', label: '应用', count: qa.bloom_counts?.apply || 0, color: ochre, tier: 'low' as const },
        { key: 'analyze', label: '分析', count: qa.bloom_counts?.analyze || 0, color: pine, tier: 'high' as const },
        { key: 'evaluate', label: '评价', count: qa.bloom_counts?.evaluate || 0, color: plum, tier: 'high' as const },
        { key: 'create', label: '创造', count: qa.bloom_counts?.create || 0, color: terracotta, tier: 'high' as const },
      ]
    : [];
  const bloomTotal = bloomItems.reduce((s, x) => s + x.count, 0);
  const bloomLowPct =
    bloomTotal > 0
      ? Math.round((bloomItems.filter((x) => x.tier === 'low').reduce((s, x) => s + x.count, 0) / bloomTotal) * 100)
      : 0;
  const bloomHighPct = bloomTotal > 0 ? Math.max(0, 100 - bloomLowPct) : 0;

  const fourMatItems = qa
    ? [
        { key: 'what', label: '是何问题', count: qa.four_mat_counts?.what || 0, color: slate },
        { key: 'how', label: '如何问题', count: qa.four_mat_counts?.how || 0, color: pine },
        { key: 'why', label: '为何问题', count: qa.four_mat_counts?.why || 0, color: ochre },
        { key: 'what_if', label: '若何问题', count: qa.four_mat_counts?.what_if || 0, color: terracotta },
      ]
    : [];
  const fourTotal = fourMatItems.reduce((s, x) => s + x.count, 0);

  const ireItems = qa?.ire_counts
    ? [
        { key: 'normal', label: '常规问答', count: qa.ire_counts.normal || 0, color: slate },
        { key: 'follow_up', label: '深度追问', count: qa.ire_counts.follow_up || 0, color: pine },
        { key: 'think_then_answer', label: '思考再答', count: qa.ire_counts.think_then_answer || 0, color: plum },
        { key: 'no_response', label: '无响应', count: qa.ire_counts.no_response || 0, color: terracotta },
      ]
    : [];
  const ireTotal = ireItems.reduce((s, x) => s + x.count, 0);

  const feedbackItems = qa?.feedback_counts
    ? [
        { key: 'specific_praise', label: '针对肯定', count: qa.feedback_counts.specific_praise || 0, color: pine },
        { key: 'encourage', label: '激励启发', count: qa.feedback_counts.encourage || 0, color: plum },
        { key: 'simple_praise', label: '简单肯定', count: qa.feedback_counts.simple_praise || 0, color: slate },
        { key: 'repeat', label: '复述回应', count: qa.feedback_counts.repeat || 0, color: ochre },
        { key: 'negative', label: '否定纠偏', count: qa.feedback_counts.negative || 0, color: terracotta },
      ]
    : [];
  const fbTotal = feedbackItems.reduce((s, x) => s + x.count, 0);

  const cps = sm?.chars_per_sec ?? 0;
  const cpsRatio = Math.max(0.03, Math.min(0.97, cps / 8));

  const behaviorPalette = [slate, pine, ochre, plum, teal, terracotta];
  const ptaPalette = [slate, pine, plum, ochre, teal, terracotta, warmGray, '#7E8E77'];

  const bins = td?.timeline_bins ?? [];
  const fallbackLanes: {
    label: string;
    pct: number;
    sec: number;
    color: string;
    modes: ('teacher' | 'student' | 'discuss' | 'silence')[];
  }[] = td
    ? [
        { label: '教师讲授', pct: td.teacher_pct, sec: td.teacher_sec, color: slate, modes: ['teacher'] },
        { label: '师生互动', pct: td.interaction_pct, sec: td.interaction_sec, color: pine, modes: ['student', 'discuss'] },
        { label: '思考留白', pct: td.silence_pct, sec: td.silence_sec, color: ochre, modes: ['silence'] },
      ]
    : [];

  // Flanders 5-axis benchmark data
  const flandersAxes = fl
    ? [
        { code: 'I/D', label: '启发/指导比', val: num(fl.id_ratio, 0), norm: 3.14, max: 4.5, fmt: num(fl.id_ratio, 0).toFixed(2) },
        { code: 'PSSR', label: '学生稳态比', val: num(fl.pssr, 0), norm: 0.83, max: 1.0, fmt: num(fl.pssr, 0).toFixed(2) },
        { code: 'CCR', label: '教学内容比', val: num(fl.ccr, 0), norm: 0.85, max: 1.0, fmt: num(fl.ccr, 0).toFixed(2) },
        { code: 'PIR', label: '学生发言比', val: num(fl.pir, 0), norm: 0.70, max: 1.0, fmt: num(fl.pir, 0).toFixed(2) },
        { code: 'TQR', label: '教师提问比', val: num(fl.tqr, 0), norm: 0.68, max: 1.0, fmt: num(fl.tqr, 0).toFixed(2) },
      ]
    : [];
  const compassCx = 82;
  const compassCy = 70;
  const compassR = 46;
  const compassPt = (idx: number, ratio: number, clampToUnit = true) => {
    const ang = -Math.PI / 2 + (idx * 2 * Math.PI) / 5;
    const r = clampToUnit ? Math.max(0.08, Math.min(1, num(ratio, 0))) : num(ratio, 1);
    return {
      x: compassCx + Math.cos(ang) * compassR * r,
      y: compassCy + Math.sin(ang) * compassR * r,
    };
  };

  const toggleAllSubScores = (skillId: string, dimsCount: number, expandAll: boolean) => {
    triggerLightHaptic();
    setExpandedDims((prev) => {
      const next = { ...prev };
      for (let i = 0; i < dimsCount; i++) {
        next[`${skillId}:${i}`] = expandAll;
      }
      return next;
    });
  };

  return (
    <View style={{ gap: spacing.md }}>
      {/* 0. Active School / Group Classroom Standard Scorecard (with Expandable Sub-Indicator Detail Scores!) */}
      {stdEvals.length > 0 ? (
        <View style={{ gap: 10 }}>
          {stdEvals.map((se, seIdx) => {
            const seDims = Array.isArray(se.dimensions) ? se.dimensions : [];
            const totalSubCount = seDims.reduce(
              (acc, dm) => acc + (Array.isArray(dm.sub_scores) ? dm.sub_scores.length : 0),
              0,
            );
            const allSubsExpanded =
              totalSubCount > 0 &&
              seDims.every((dm, i) => !dm.sub_scores?.length || Boolean(expandedDims[`${se.skill_id}:${i}`]));
            const overallScore = Math.round(num(se.overall_score, 0));
            const overallColor = overallScore >= 85 ? pine : overallScore >= 70 ? slate : ochre;

            return (
              <Card key={`${se.skill_id}-${seIdx}`} variant="surface" padding="md">
                <View style={{ gap: 12 }}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <SymbolIcon name="sparkles" size={14} color={colors.accent} />
                        <Text style={[typography.headline, { color: colors.text, flexShrink: 1 }]}>
                          校本标准：{se.standard_name}
                        </Text>
                      </View>
                      <Text style={[typography.caption2, { color: colors.textDim }]}>
                        {se.school_or_group ? `${se.school_or_group} · ` : ''}
                        {totalSubCount > 0
                          ? `${seDims.length} 个一级维度 · ${totalSubCount} 项二级细节分`
                          : `${seDims.length} 个核心评价维度`}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                      <Text
                        style={[
                          typography.title2,
                          {
                            color: overallColor,
                            fontWeight: '800',
                            fontVariant: ['tabular-nums'],
                          },
                        ]}>
                        {overallScore}
                        <Text style={{ fontSize: 12, fontWeight: '600' }}> 分</Text>
                      </Text>
                      <Pill
                        label={se.overall_verdict || '评估完成'}
                        tone={overallScore >= 80 ? 'success' : 'accent'}
                        size="sm"
                      />
                    </View>
                  </View>

                  {se.summary ? (
                    <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                      {se.summary}
                    </Text>
                  ) : null}

                  {totalSubCount > 0 ? (
                    <View style={styles.rowBetween}>
                      <Text style={[typography.caption2, { color: colors.textDim }]}>
                        点击任一维度可展开查看逐条二级指标得分与表现等级
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => toggleAllSubScores(se.skill_id, seDims.length, !allSubsExpanded)}
                        style={[
                          styles.expandAllChip,
                          {
                            backgroundColor: colors.accentSoft,
                            borderColor: colors.accentBorder,
                            borderRadius: radii.pill,
                          },
                        ]}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.accent }}>
                          {allSubsExpanded ? '收起全部细项' : '展开全部细项'}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}

                  <View style={{ gap: 10 }}>
                    {seDims.map((d, idx) => {
                      const dimScore = Math.max(0, Math.min(100, Math.round(num(d.score, 0))));
                      const toneColor =
                        d.status === '达标' ? pine : d.status === '部分达标' ? ochre : terracotta;
                      const subs = Array.isArray(d.sub_scores) ? d.sub_scores : [];
                      const dimKey = `${se.skill_id}:${idx}`;
                      const isSubOpen = Boolean(expandedDims[dimKey]);

                      return (
                        <View
                          key={`${d.name}-${idx}`}
                          style={[
                            styles.stdDimBox,
                            {
                              backgroundColor: colors.surfaceSoft,
                              borderRadius: radii.md,
                              borderWidth: StyleSheet.hairlineWidth,
                              borderColor: colors.border,
                            },
                          ]}>
                          <Pressable
                            disabled={subs.length === 0}
                            onPress={() => {
                              if (subs.length === 0) return;
                              triggerLightHaptic();
                              setExpandedDims((prev) => ({ ...prev, [dimKey]: !prev[dimKey] }));
                            }}
                            style={{ gap: 6 }}>
                            <View style={styles.rowBetween}>
                              <Text
                                style={[
                                  typography.caption1,
                                  { color: colors.text, fontWeight: '700', flex: 1 },
                                ]}>
                                {idx + 1}. {d.name}
                                {d.weight ? ` (权重 ${num(d.weight, 0)})` : ''}
                              </Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                <Text
                                  style={[
                                    typography.caption1,
                                    { color: toneColor, fontWeight: '800', fontVariant: ['tabular-nums'] },
                                  ]}>
                                  {dimScore}分
                                </Text>
                                <View
                                  style={[
                                    styles.statusBadge,
                                    { backgroundColor: isDark ? '#1D2027' : '#FFFFFF', borderColor: toneColor },
                                  ]}>
                                  <Text style={{ fontSize: 10, fontWeight: '700', color: toneColor }}>
                                    {d.level || d.status}
                                  </Text>
                                </View>
                              </View>
                            </View>

                            <View style={[styles.miniBarBg, { backgroundColor: trackBg }]}>
                              <View
                                style={[
                                  styles.miniBarFill,
                                  { width: `${Math.max(4, dimScore)}%`, backgroundColor: toneColor },
                                ]}
                              />
                            </View>

                            {d.evidence ? (
                              <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                                实录依据：{d.evidence}
                              </Text>
                            ) : null}
                            {d.suggestion ? (
                              <Text style={[typography.caption2, { color: colors.accent, lineHeight: 17 }]}>
                                优化建议：{d.suggestion}
                              </Text>
                            ) : null}

                            {subs.length > 0 ? (
                              <View style={styles.subToggleRow}>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: slate }}>
                                  {isSubOpen ? `收起 ${subs.length} 项二级细节分` : `查看 ${subs.length} 项二级细节分`}
                                </Text>
                                <SymbolIcon
                                  name={isSubOpen ? 'chevron.up' : 'chevron.down'}
                                  size={11}
                                  color={slate}
                                />
                              </View>
                            ) : null}
                          </Pressable>

                          {/* Expandable Per-Sub-Indicator Detail Scores */}
                          {isSubOpen && subs.length > 0 ? (
                            <View
                              style={[
                                styles.subScoresWrap,
                                {
                                  borderTopColor: colors.separator,
                                  backgroundColor: isDark ? '#17191F' : '#FAF7F1',
                                  borderRadius: radii.sm,
                                },
                              ]}>
                              {subs.map((ss, sIdx) => {
                                const sc = Math.max(0, Math.min(100, Math.round(num(ss.score, 0))));
                                const sTone =
                                  ss.status === '达标' ? pine : ss.status === '部分达标' ? ochre : terracotta;
                                return (
                                  <View
                                    key={`${ss.code || ss.name}-${sIdx}`}
                                    style={[
                                      styles.subScoreRow,
                                      sIdx > 0 && {
                                        borderTopWidth: StyleSheet.hairlineWidth,
                                        borderTopColor: colors.separator,
                                        paddingTop: 8,
                                      },
                                    ]}>
                                    <View style={styles.rowBetween}>
                                      <Text
                                        style={[
                                          typography.caption2,
                                          { color: colors.text, fontWeight: '700', flex: 1 },
                                        ]}>
                                        {ss.code ? `${ss.code} ` : ''}{ss.name}
                                        {ss.weight ? ` (权 ${num(ss.weight, 0)})` : ''}
                                      </Text>
                                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                        <Text
                                          style={{
                                            fontSize: 11.5,
                                            fontWeight: '700',
                                            color: sTone,
                                            fontVariant: ['tabular-nums'],
                                          }}>
                                          {sc}分
                                        </Text>
                                        <View
                                          style={[
                                            styles.subLevelPill,
                                            { borderColor: sTone, backgroundColor: isDark ? '#22252E' : '#FFFFFF' },
                                          ]}>
                                          <Text style={{ fontSize: 9.5, fontWeight: '700', color: sTone }}>
                                            {ss.level || ss.status}
                                          </Text>
                                        </View>
                                      </View>
                                    </View>
                                    <View style={[styles.subMiniBarBg, { backgroundColor: trackBg }]}>
                                      <View
                                        style={[
                                          styles.miniBarFill,
                                          { width: `${Math.max(4, sc)}%`, backgroundColor: sTone },
                                        ]}
                                      />
                                    </View>
                                    {ss.evidence ? (
                                      <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                                        依据：{ss.evidence}
                                      </Text>
                                    ) : null}
                                    {ss.suggestion ? (
                                      <Text style={[typography.caption2, { color: colors.accent, lineHeight: 16 }]}>
                                        建议：{ss.suggestion}
                                      </Text>
                                    ) : null}
                                  </View>
                                );
                              })}
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>

                  <View style={styles.rowBetween}>
                    {onRescoreWithStandards ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={isRescoring}
                        onPress={() => {
                          triggerLightHaptic();
                          onRescoreWithStandards();
                        }}
                        style={{ opacity: isRescoring ? 0.5 : 1 }}>
                        <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
                          {isRescoring ? '正在按最新标准重评…' : '按最新标准重评（约15秒）'}
                        </Text>
                      </Pressable>
                    ) : (
                      <View />
                    )}
                    {onOpenStandards ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          onOpenStandards();
                        }}
                        style={styles.manageStdLink}>
                        <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                          管理标准 ›
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </Card>
            );
          })}

          {activeStandardsCount > stdEvals.length && onRescoreWithStandards ? (
            <Pressable
              accessibilityRole="button"
              disabled={isRescoring}
              onPress={() => {
                triggerLightHaptic();
                onRescoreWithStandards();
              }}
              style={[
                styles.stdInviteBar,
                {
                  backgroundColor: colors.accentSoft,
                  borderColor: colors.accentBorder,
                  borderRadius: radii.md,
                  opacity: isRescoring ? 0.6 : 1,
                },
              ]}>
              <SymbolIcon name="arrow.triangle.2.circlepath" size={14} color={colors.accent} />
              <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700', flex: 1 }]}>
                {isRescoring
                  ? '正在按最新校本标准重评中…'
                  : `已新增校本标准（共 ${activeStandardsCount} 项）· 点此免重转写秒评`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : onOpenStandards || (activeStandardsCount > 0 && onRescoreWithStandards) ? (
        <View
          style={[
            styles.stdInviteCard,
            {
              backgroundColor: colors.accentSoft,
              borderColor: colors.accentBorder,
              borderRadius: radii.md,
            },
          ]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerLightHaptic();
              onOpenStandards?.();
            }}
            style={styles.stdInviteTopRow}>
            <SymbolIcon name="sparkles" size={15} color={colors.accent} />
            <View style={{ flex: 1 }}>
              <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                {activeStandardsCount > 0
                  ? `已启用 ${activeStandardsCount} 项校本标准，可立即为本节打分`
                  : '接入本校 / 集团课堂评价标准'}
              </Text>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                支持多级观察量表，一份标准同步服务教案评审与课堂实录逐细项打分
              </Text>
            </View>
            {onOpenStandards ? <SymbolIcon name="chevron.right" size={12} color={colors.accent} /> : null}
          </Pressable>
          {activeStandardsCount > 0 && onRescoreWithStandards ? (
            <Pressable
              accessibilityRole="button"
              disabled={isRescoring}
              onPress={() => {
                triggerLightHaptic();
                onRescoreWithStandards();
              }}
              style={[
                styles.rescorePillBtn,
                {
                  backgroundColor: colors.accent,
                  borderRadius: radii.md,
                  opacity: isRescoring ? 0.65 : 1,
                },
              ]}>
              <SymbolIcon name="wand.and.stars" size={13} color="#FFFFFF" />
              <Text style={[typography.caption1, { color: '#FFFFFF', fontWeight: '700' }]}>
                {isRescoring ? '正在按本校标准重评…' : '按本校标准立即重评（免重转写，约 15 秒）'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* 1. Classroom Time Allocation Editorial Filmstrip */}
      {bt.length > 0 || td ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>课堂时间脉络</Text>
              <Pill label={td?.teaching_style || st?.mode_label || '混合型'} tone="accent" size="sm" />
            </View>

            {bt.length > 0 ? (
              <View style={{ gap: 9 }}>
                {bt.map((lane, idx) => {
                  const col = behaviorPalette[idx % behaviorPalette.length];
                  const segs = Array.isArray(lane.segments) ? lane.segments : [];
                  const pctClamped = Math.max(0, Math.min(100, num(lane.pct, 0)));
                  return (
                    <View key={`${lane.label}-${idx}`} style={{ gap: 4 }}>
                      <View style={styles.rowBetween}>
                        <View style={styles.legendLeft}>
                          <View style={[styles.legendSwatch, { backgroundColor: col }]} />
                          <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                            {lane.label}
                          </Text>
                        </View>
                        <Text
                          style={[
                            typography.caption1,
                            { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                          ]}>
                          {fmtMinSec(lane.sec)} · {pctClamped}%
                        </Text>
                      </View>
                      <Svg width="100%" height={14} viewBox="0 0 300 14" preserveAspectRatio="none">
                        <Rect x={0} y={2} width={300} height={10} rx={3} fill={trackBg} />
                        {[75, 150, 225].map((tx) => (
                          <Line key={tx} x1={tx} y1={1} x2={tx} y2={13} stroke={gridStroke} strokeWidth={0.8} strokeDasharray="2 2" />
                        ))}
                        {segs.length > 0
                          ? segs.map((sg, sIdx) => {
                              const sMin = Math.max(0, num(sg.start_min, 0));
                              const eMin = Math.max(sMin, num(sg.end_min, sMin));
                              const x = Math.max(0, Math.min(296, (sMin / totalMin) * 300));
                              const rawW = Math.max(4, ((eMin - sMin) / totalMin) * 300);
                              const w = Math.max(0, Math.min(300 - x, rawW));
                              if (w <= 0) return null;
                              return <Rect key={sIdx} x={x} y={2} width={w} height={10} rx={2.5} fill={col} />;
                            })
                          : pctClamped > 0 ? (
                              <Rect x={0} y={2} width={Math.max(4, (pctClamped / 100) * 300)} height={10} rx={3} fill={col} />
                            ) : null}
                      </Svg>
                    </View>
                  );
                })}
                <View style={styles.rowBetween}>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>0 min</Text>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    {Math.round(totalMinLabel * 0.25)} min
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    {Math.round(totalMinLabel * 0.5)} min
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    {Math.round(totalMinLabel * 0.75)} min
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>{totalMinLabel} min</Text>
                </View>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {fallbackLanes.map((lane) => (
                  <View key={lane.label} style={{ gap: 4 }}>
                    <View style={styles.rowBetween}>
                      <View style={styles.legendLeft}>
                        <View style={[styles.legendSwatch, { backgroundColor: lane.color }]} />
                        <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                          {lane.label}
                        </Text>
                      </View>
                      <Text
                        style={[
                          typography.caption1,
                          { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                        ]}>
                        {fmtMinSec(lane.sec)} · {num(lane.pct, 0)}%
                      </Text>
                    </View>
                    <Svg width="100%" height={14} viewBox="0 0 300 14" preserveAspectRatio="none">
                      <Rect x={0} y={2} width={300} height={10} rx={3} fill={trackBg} />
                      {bins.length >= 4 ? (
                        bins.map((b, idx) => {
                          if (!lane.modes.includes(b.mode)) return null;
                          const segW = Math.max(3, 300 / bins.length - 1);
                          const x = (idx / bins.length) * 300;
                          return <Rect key={idx} x={x} y={2} width={Math.max(0, Math.min(300 - x, segW))} height={10} rx={2} fill={lane.color} />;
                        })
                      ) : (
                        <Rect
                          x={0}
                          y={2}
                          width={Math.max(4, Math.min(300, Math.round((num(lane.pct, 0) / 100) * 300)))}
                          height={10}
                          rx={3}
                          fill={lane.color}
                        />
                      )}
                    </Svg>
                  </View>
                ))}
              </View>
            )}
          </View>
        </Card>
      ) : null}

      {/* 2. PTA Teaching Process Model */}
      {pta.length > 0 ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>PTA 教学过程轨迹</Text>
              <Pill label="活动分布" tone="neutral" size="sm" />
            </View>
            <View style={{ gap: 8 }}>
              {pta
                .filter((p) => num(p.sec, 0) > 0 || (Array.isArray(p.segments) && p.segments.length > 0))
                .map((lane, idx) => {
                  const col = ptaPalette[idx % ptaPalette.length];
                  const segs = Array.isArray(lane.segments) ? lane.segments : [];
                  const pctClamped = Math.max(0, Math.min(100, num(lane.pct, 0)));
                  return (
                    <View key={`${lane.label}-${idx}`} style={{ gap: 3 }}>
                      <View style={styles.rowBetween}>
                        <View style={styles.legendLeft}>
                          <View style={[styles.legendSwatch, { backgroundColor: col }]} />
                          <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                            {lane.label}
                          </Text>
                        </View>
                        <Text
                          style={[
                            typography.caption2,
                            { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                          ]}>
                          {fmtMinSec(lane.sec)} · {pctClamped}%
                        </Text>
                      </View>
                      <Svg width="100%" height={10} viewBox="0 0 300 10" preserveAspectRatio="none">
                        <Rect x={0} y={1} width={300} height={8} rx={2.5} fill={trackBg} />
                        {segs.length > 0
                          ? segs.map((sg, sIdx) => {
                              const sMin = Math.max(0, num(sg.start_min, 0));
                              const eMin = Math.max(sMin, num(sg.end_min, sMin));
                              const x = Math.max(0, Math.min(296, (sMin / totalMin) * 300));
                              const rawW = Math.max(4, ((eMin - sMin) / totalMin) * 300);
                              const w = Math.max(0, Math.min(300 - x, rawW));
                              if (w <= 0) return null;
                              return <Rect key={sIdx} x={x} y={1} width={w} height={8} rx={2} fill={col} />;
                            })
                          : pctClamped > 0 ? (
                              <Rect x={0} y={1} width={Math.max(4, (pctClamped / 100) * 300)} height={8} rx={2.5} fill={col} />
                            ) : null}
                      </Svg>
                    </View>
                  );
                })}
            </View>
            {pta.some((p) => num(p.sec, 0) === 0 && (!Array.isArray(p.segments) || p.segments.length === 0)) ? (
              <Text style={[typography.caption2, { color: colors.textDim }]}>
                本节未明显出现：
                {pta
                  .filter((p) => num(p.sec, 0) === 0 && (!Array.isArray(p.segments) || p.segments.length === 0))
                  .map((p) => p.label)
                  .join(' · ')}
              </Text>
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* 3. Learning Behavior & Retention (EduPi Original Horizontal Tiered Retention Funnel) */}
      {lp && Array.isArray(lp.tiers) && lp.tiers.length > 0 ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>学习投入与知识留存</Text>
              <Pill
                label={`估算留存 ${num(lp.estimated_retention_pct, 0)}%`}
                tone={num(lp.estimated_retention_pct, 0) >= 30 ? 'success' : 'accent'}
                size="sm"
              />
            </View>

            {/* Passive vs Active Editorial Split Bar */}
            <View style={{ gap: 6 }}>
              <View style={styles.rowBetween}>
                <Text style={[typography.caption1, { color: slate, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                  被动接收 {num(lp.passive_pct, 0)}%
                </Text>
                <Text style={[typography.caption1, { color: pine, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>
                  主动建构 {num(lp.active_pct, 0)}%
                </Text>
              </View>
              <View style={[styles.stackBarWrap, { backgroundColor: trackBg, height: 10 }]}>
                {num(lp.passive_pct, 0) > 0 ? (
                  <View style={{ flex: num(lp.passive_pct, 0), height: '100%', backgroundColor: slate, marginRight: 2 }} />
                ) : null}
                {num(lp.active_pct, 0) > 0 ? (
                  <View style={{ flex: num(lp.active_pct, 0), height: '100%', backgroundColor: pine }} />
                ) : null}
              </View>
            </View>

            {/* 7-Tier Horizontal Funnel Rows */}
            <View style={{ gap: 7 }}>
              {lp.tiers.slice(0, 7).map((tier, idx) => {
                const pctClamped = Math.max(0, Math.min(100, num(tier.pct, 0)));
                const isActiveTier = tier.kind === 'active';
                const col = isActiveTier ? pine : slate;
                const isGroupBoundary = idx === 4;
                return (
                  <View
                    key={`${tier.label}-${idx}`}
                    style={[
                      styles.funnelRow,
                      isGroupBoundary && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.separator,
                        paddingTop: 7,
                      },
                    ]}>
                    <Text
                      numberOfLines={1}
                      style={[
                        typography.caption2,
                        { width: 52, color: colors.text, fontWeight: isActiveTier ? '700' : '500' },
                      ]}>
                      {tier.label}
                    </Text>
                    <View style={[styles.funnelTrack, { backgroundColor: trackBg }]}>
                      {pctClamped > 0 ? (
                        <View
                          style={{
                            width: `${Math.max(3, pctClamped)}%`,
                            height: '100%',
                            borderRadius: 4,
                            backgroundColor: col,
                          }}
                        />
                      ) : null}
                    </View>
                    <Text
                      style={{
                        width: 34,
                        textAlign: 'right',
                        fontSize: 11.5,
                        fontWeight: '700',
                        color: pctClamped > 0 ? colors.text : colors.textDim,
                        fontVariant: ['tabular-nums'],
                      }}>
                      {Math.round(pctClamped)}%
                    </Text>
                    <View
                      style={[
                        styles.retentionTag,
                        { backgroundColor: colors.surfaceSoft },
                      ]}>
                      <Text style={{ fontSize: 9.5, color: isActiveTier ? pine : colors.textDim, fontVariant: ['tabular-nums'] }}>
                        留存{Math.round(num(tier.retention_rate, 0))}%
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>

            {lp.comment ? (
              <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                {lp.comment}
              </Text>
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* 4. Speech Pace & Classroom Process Reconstruction */}
      {sm || pr ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 12 }}>
            {sm ? (
              <>
                <View style={styles.rowBetween}>
                  <Text style={[typography.headline, { color: colors.text }]}>讲授语速与节奏</Text>
                  <Pill
                    label={sm.pace_verdict || '正常语速'}
                    tone={cps >= 3 && cps <= 6 ? 'success' : 'neutral'}
                    size="sm"
                  />
                </View>

                <View style={styles.kpiGrid}>
                  <View style={[styles.kpiTile, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>课程时长</Text>
                    <Text style={[typography.headline, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                      {totalMinLabel} 分钟
                    </Text>
                  </View>
                  <View style={[styles.kpiTile, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>转写字数</Text>
                    <Text style={[typography.headline, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                      {sm.word_count} 字
                    </Text>
                  </View>
                  <View style={[styles.kpiTile, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>平均语速</Text>
                    <Text style={[typography.headline, { color: terracotta, fontVariant: ['tabular-nums'] }]}>
                      {sm.chars_per_sec > 0 ? `${sm.chars_per_sec} 字/秒` : '--'}
                    </Text>
                  </View>
                  <View style={[styles.kpiTile, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>候答留白</Text>
                    <Text style={[typography.headline, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                      {sm.wait_time_count} 次
                    </Text>
                  </View>
                </View>

                {cps > 0 ? (
                  <View style={{ gap: 4 }}>
                    <Svg width="100%" height={22} viewBox="0 0 300 22">
                      <Rect x={0} y={7} width={300} height={8} rx={4} fill={trackBg} />
                      <Rect
                        x={112.5}
                        y={7}
                        width={112.5}
                        height={8}
                        rx={4}
                        fill={isDark ? '#1D3D35' : '#CFE6DE'}
                      />
                      <Circle cx={Math.round(cpsRatio * 300)} cy={11} r={7} fill={pine} />
                      <Circle cx={Math.round(cpsRatio * 300)} cy={11} r={2.8} fill="#FFFFFF" />
                    </Svg>
                    <View style={styles.rowBetween}>
                      <Text style={[typography.caption2, { color: colors.textDim }]}>0 字/秒</Text>
                      <Text style={[typography.caption2, { color: pine, fontWeight: '600' }]}>
                        舒适语速区间 3~6 字/秒
                      </Text>
                      <Text style={[typography.caption2, { color: colors.textDim }]}>8+ 字/秒</Text>
                    </View>
                  </View>
                ) : null}
              </>
            ) : null}

            {pr ? (
              <View
                style={[
                  styles.reconBox,
                  {
                    borderTopWidth: sm ? StyleSheet.hairlineWidth : 0,
                    borderTopColor: colors.separator,
                    paddingTop: sm ? 12 : 0,
                  },
                ]}>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                  课堂流程重构评估
                </Text>
                <View style={{ gap: 8 }}>
                  {[
                    { label: '课前 → 课中衔接', level: pr.pre_in_level, score: pr.pre_in_score },
                    { label: '课中 → 课后延伸', level: pr.in_post_level, score: pr.in_post_score },
                  ].map((row) => (
                    <View key={row.label} style={{ gap: 5 }}>
                      <View style={styles.rowBetween}>
                        <Text style={[typography.caption1, { color: colors.text }]}>{row.label}</Text>
                        <Text style={[typography.caption1, { color: terracotta, fontWeight: '700' }]}>
                          {row.level}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {(['初阶', '进阶', '高阶'] as const).map((stepLbl, idx) => {
                          const reached = idx + 1 <= num(row.score, 2);
                          return (
                            <View
                              key={stepLbl}
                              style={[
                                styles.stepCapsule,
                                {
                                  backgroundColor: reached ? terracotta : trackBg,
                                },
                              ]}>
                              <Text
                                style={{
                                  fontSize: 10,
                                  fontWeight: '700',
                                  color: reached ? '#FFFFFF' : colors.textDim,
                                }}>
                                {stepLbl}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  ))}
                </View>
                {pr.comment ? (
                  <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                    {pr.comment}
                  </Text>
                ) : null}
                {pr.suggestion ? (
                  <Text style={[typography.caption2, { color: colors.accent, lineHeight: 18 }]}>
                    改进建议：{pr.suggestion}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* 5. New Curriculum & Core Competencies Alignment */}
      {ca && ca.summary ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 10 }}>
            <Text style={[typography.headline, { color: colors.text }]}>新课标与核心素养落实</Text>
            {ca.core_competencies?.length > 0 ? (
              <View style={styles.chipWrap}>
                {ca.core_competencies.map((comp, idx) => (
                  <Pill key={`${comp}-${idx}`} label={comp} tone="accent" size="sm" />
                ))}
              </View>
            ) : null}
            <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
              {ca.summary}
            </Text>
            {ca.suggestions?.length > 0 ? (
              <View style={{ gap: 5 }}>
                {ca.suggestions.map((sg, idx) => (
                  <Text
                    key={idx}
                    style={[typography.caption2, { color: colors.text, lineHeight: 18 }]}>
                    · {sg}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* 6. Questioning Analysis (EduPi Stem-Dot Plot + Bloom 2x3 Cards + Stacked Editorial Bars) */}
      {qa && (bloomTotal > 0 || (qa.scatter_points?.length ?? 0) > 0) ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 14 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>提问有效性深度分析</Text>
              <Pill
                label={`均分 ${qa.avg_effectiveness || 0} 分`}
                tone={(qa.avg_effectiveness || 0) >= 75 ? 'success' : 'accent'}
                size="sm"
              />
            </View>

            <View style={styles.trioRow}>
              <View style={[styles.trioTile, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>核心提问</Text>
                <Text style={[typography.headline, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                  {qa.total_questions || 0} 次
                </Text>
              </View>
              <View style={[styles.trioTile, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>有效理答</Text>
                <Text style={[typography.headline, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                  {qa.eval_count ?? fbTotal} 次
                </Text>
              </View>
              <View style={[styles.trioTile, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>高阶提问</Text>
                <Text style={[typography.headline, { color: pine, fontVariant: ['tabular-nums'] }]}>
                  {bloomHighPct}%
                </Text>
              </View>
            </View>

            {qa.summary ? (
              <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                {qa.summary}
              </Text>
            ) : null}

            {/* Interactive Editorial Stem-Dot Lollipop Timeline */}
            {(qa.scatter_points?.length ?? 0) > 0 ? (() => {
              const pts = qa.scatter_points ?? [];
              const safePulseIdx =
                selectedPulseIdx !== null && selectedPulseIdx >= 0 && selectedPulseIdx < pts.length
                  ? selectedPulseIdx
                  : null;
              const selectedPt = safePulseIdx !== null ? pts[safePulseIdx] : null;
              const selectedTimeLabel = selectedPt ? fmtTimestampFromMin(selectedPt.minute) : null;
              return (
                <View style={{ gap: 6 }}>
                  <View style={styles.rowBetween}>
                    <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                      提问质量时间脉冲（0 ~ {totalMinLabel} 分钟）
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textDim }]}>
                      {safePulseIdx !== null ? '再点节点复原' : '点节点看分值'}
                    </Text>
                  </View>
                  <View style={styles.svgInteractiveHost}>
                    <Svg width="100%" height={134} viewBox="0 0 310 134">
                      {[100, 75, 50, 25].map((scoreTick) => {
                        const y = 14 + ((100 - scoreTick) / 100) * 94;
                        return (
                          <React.Fragment key={scoreTick}>
                            <Line x1={30} y1={y} x2={298} y2={y} stroke={gridStroke} strokeDasharray="2 3" strokeWidth={0.9} />
                            <SvgText x={24} y={y + 3} textAnchor="end" fontSize={9} fill={colors.textDim}>
                              {scoreTick}
                            </SvgText>
                          </React.Fragment>
                        );
                      })}
                      <Line x1={30} y1={108} x2={298} y2={108} stroke={gridStroke} strokeWidth={1.2} />
                      {pts.map((pt, idx) => {
                        const ptMin = Math.min(totalMin, Math.max(0, num(pt.minute, 0)));
                        const ptScore = Math.min(100, Math.max(0, num(pt.score, 0)));
                        const cx = 34 + (ptMin / totalMin) * 260;
                        const cy = 14 + ((100 - ptScore) / 100) * 94;
                        const piPopPalette = isDark
                          ? ['#A78BFA', '#2DD4BF', '#FACC15', '#FF6B9D', '#60A5FA']
                          : ['#7A3BFF', '#2EC4B6', '#F5B700', '#FF5C8A', '#4B6BFF'];
                        const col =
                          isPiPlanet
                            ? piPopPalette[idx % piPopPalette.length]
                            : ptScore >= 80
                              ? pine
                              : ptScore >= 65
                                ? slate
                                : terracotta;
                        const isSelected = safePulseIdx === idx;
                        const dimmed = safePulseIdx !== null && !isSelected;
                        return (
                          <React.Fragment key={idx}>
                            <Line
                              x1={cx}
                              y1={108}
                              x2={cx}
                              y2={cy}
                              stroke={col}
                              strokeWidth={isSelected ? 2.4 : 1.6}
                              opacity={dimmed ? 0.2 : isSelected ? 0.85 : 0.48}
                            />
                            {isSelected ? (
                              <Circle cx={cx} cy={cy} r={8.5} fill={col} opacity={0.22} />
                            ) : null}
                            <Circle
                              cx={cx}
                              cy={cy}
                              r={isSelected ? 5.2 : 4.3}
                              fill={col}
                              opacity={dimmed ? 0.35 : 1}
                            />
                            <Circle
                              cx={cx}
                              cy={cy}
                              r={isSelected ? 2.1 : 1.7}
                              fill="#FFFFFF"
                              opacity={dimmed ? 0.4 : 1}
                            />
                          </React.Fragment>
                        );
                      })}
                      <SvgText x={32} y={124} fontSize={9} fill={colors.textDim}>0分</SvgText>
                      <SvgText x={164} y={124} textAnchor="middle" fontSize={9} fill={colors.textDim}>
                        {Math.round(totalMinLabel / 2)}分
                      </SvgText>
                      <SvgText x={296} y={124} textAnchor="end" fontSize={9} fill={colors.textDim}>
                        {totalMinLabel}分
                      </SvgText>
                    </Svg>

                    {/* Aligned touch targets for every question lollipop */}
                    <View style={styles.pulseHitLayer} pointerEvents="box-none">
                      {pts.map((pt, idx) => {
                        const ptMin = Math.min(totalMin, Math.max(0, num(pt.minute, 0)));
                        const leftPct = ((34 + (ptMin / totalMin) * 260) / 310) * 100;
                        return (
                          <Pressable
                            key={`pulse-hit-${idx}`}
                            accessibilityRole="button"
                            accessibilityLabel={`查看第 ${idx + 1} 个提问，有效性 ${Math.round(num(pt.score, 0))} 分`}
                            onPress={() => {
                              triggerSelectionHaptic();
                              setSelectedPulseIdx((prev) => (prev === idx ? null : idx));
                            }}
                            style={[styles.pulseHitCol, { left: `${Math.max(4, Math.min(92, leftPct - 4))}%` }]}
                          />
                        );
                      })}
                    </View>
                  </View>

                  {selectedPt && selectedTimeLabel ? (
                    <View
                      style={[
                        styles.chartReadoutBar,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.separator,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          typography.caption2,
                          { color: colors.text, fontWeight: '600', flex: 1, fontVariant: ['tabular-nums'] },
                        ]}>
                        第 {(safePulseIdx ?? 0) + 1} 问 · {selectedTimeLabel} · 有效性{' '}
                        {Math.round(num(selectedPt.score, 0))} 分
                        {num(selectedPt.score, 0) >= 80
                          ? '（高质量启发）'
                          : num(selectedPt.score, 0) >= 65
                            ? '（常规有效）'
                            : '（建议追问深化）'}
                      </Text>
                      {onJumpToTimeLabel ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            triggerLightHaptic();
                            onJumpToTimeLabel(selectedTimeLabel);
                          }}
                          style={[
                            styles.timeChip,
                            { backgroundColor: colors.accentSoft, borderRadius: radii.pill },
                          ]}>
                          <SymbolIcon name="play.fill" size={8} color={colors.accent} />
                          <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                            跳播
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })() : null}

            {/* Bloom 6-Tier Editorial Micro-Grid + Low/High Meter */}
            {bloomTotal > 0 ? (
              <View style={{ gap: 8 }}>
                <View style={styles.rowBetween}>
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                    布鲁姆认知层级
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textMuted, fontVariant: ['tabular-nums'] }]}>
                    初阶 {bloomLowPct}% · 高阶 {bloomHighPct}%
                  </Text>
                </View>
                <View style={[styles.stackBarWrap, { backgroundColor: trackBg, height: 8 }]}>
                  {bloomLowPct > 0 ? (
                    <View style={{ flex: bloomLowPct, height: '100%', backgroundColor: slate, marginRight: 2 }} />
                  ) : null}
                  {bloomHighPct > 0 ? (
                    <View style={{ flex: bloomHighPct, height: '100%', backgroundColor: pine }} />
                  ) : null}
                </View>
                <View style={styles.bloomGrid}>
                  {bloomItems.map((item) => {
                    const pct = Math.round((item.count / Math.max(1, bloomTotal)) * 100);
                    return (
                      <View
                        key={item.key}
                        style={[
                          styles.bloomCell,
                          { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
                        ]}>
                        <View style={styles.rowBetween}>
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.text }}>
                            {item.label}
                          </Text>
                          <Text style={{ fontSize: 10, color: item.tier === 'high' ? pine : colors.textDim }}>
                            {item.tier === 'high' ? '高阶' : '初阶'}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: item.color, fontVariant: ['tabular-nums'] }}>
                          {pct}% <Text style={{ fontSize: 10, fontWeight: '500', color: colors.textMuted }}>({item.count}次)</Text>
                        </Text>
                        <View style={[styles.subMiniBarBg, { backgroundColor: trackBg }]}>
                          <View
                            style={{
                              width: `${Math.max(item.count > 0 ? 8 : 0, pct)}%`,
                              height: '100%',
                              borderRadius: 2,
                              backgroundColor: item.color,
                            }}
                          />
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* IRE Stacked Telemetry */}
            {ireTotal > 0 ? (
              <StackedSegmentTelemetry
                title="IRE 师生问答模式"
                totalLabel={`共 ${ireTotal} 轮`}
                items={ireItems}
                trackBg={trackBg}
                textColor={colors.text}
                mutedColor={colors.textMuted}
                chipBg={colors.surfaceSoft}
              />
            ) : null}

            {/* 4MAT Stacked Telemetry */}
            {fourTotal > 0 ? (
              <StackedSegmentTelemetry
                title="4MAT 四何问题结构"
                totalLabel={`共 ${fourTotal} 题`}
                items={fourMatItems}
                trackBg={trackBg}
                textColor={colors.text}
                mutedColor={colors.textMuted}
                chipBg={colors.surfaceSoft}
              />
            ) : null}

            {/* Teacher Feedback 5-Type Stacked Telemetry */}
            {fbTotal > 0 ? (
              <StackedSegmentTelemetry
                title="教师理答评价类型"
                totalLabel={`共 ${fbTotal} 次`}
                items={feedbackItems}
                trackBg={trackBg}
                textColor={colors.text}
                mutedColor={colors.textMuted}
                chipBg={colors.surfaceSoft}
              />
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* 7. Flanders 5-Dimension Benchmark Bars + Interactive Pigou Comparison-Radar Polar Compass */}
      {fl && flandersAxes.length === 5 ? (() => {
        const aboveCount = flandersAxes.filter((ax) => ax.val - ax.norm >= -0.05).length;
        const weakestAxis = [...flandersAxes].sort(
          (a, b) => (a.val - a.norm) / a.max - (b.val - b.norm) / b.max,
        )[0];
        const activeAxis = flandersAxes.find((ax) => ax.code === selectedAxisCode) ?? null;
        return (
        <Card variant="surface" padding="md">
          <View style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>弗兰德斯互动常模对比</Text>
              <Pill
                label={`达标 ${aboveCount}/5 维`}
                tone={aboveCount >= 4 ? 'success' : 'neutral'}
                size="sm"
              />
            </View>

            {/* Norm-Benchmark Comparison Rows (tap any row to highlight axis vertex on radar) */}
            <View style={{ gap: 7 }}>
              {flandersAxes.map((ax) => {
                const valPct = Math.max(4, Math.min(100, (ax.val / ax.max) * 100));
                const normPct = Math.max(4, Math.min(98, (ax.norm / ax.max) * 100));
                const delta = ax.val - ax.norm;
                const aboveNorm = delta >= -0.05;
                const barCol = aboveNorm ? pine : terracotta;
                const isFocused = selectedAxisCode === ax.code;
                return (
                  <Pressable
                    key={ax.code}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isFocused }}
                    onPress={() => {
                      triggerSelectionHaptic();
                      setSelectedAxisCode((prev) => (prev === ax.code ? null : ax.code));
                    }}
                    style={[
                      styles.flandersAxisRow,
                      isFocused && {
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.accentBorder,
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <View style={styles.rowBetween}>
                      <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                        {ax.label}{' '}
                        <Text style={{ color: isFocused ? colors.accent : colors.textDim }}>
                          ({ax.code})
                        </Text>
                      </Text>
                      <Text style={{ fontSize: 11.5, color: barCol, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                        {ax.fmt}{' '}
                        <Text style={{ fontWeight: '500', color: colors.textDim }}>
                          / 常模 {ax.norm}
                        </Text>
                      </Text>
                    </View>
                    <View style={[styles.normTrack, { backgroundColor: trackBg }]}>
                      <View
                        style={{
                          width: `${valPct}%`,
                          height: '100%',
                          borderRadius: 4,
                          backgroundColor: barCol,
                        }}
                      />
                      {/* Reference Norm Vertical Marker */}
                      <View
                        style={[
                          styles.normMarker,
                          { left: `${normPct}%`, backgroundColor: ochre },
                        ]}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {/* Interactive Polar Contour + Series Focus Toggles */}
            <View style={[styles.compassStrip, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
              <Svg width={164} height={140} viewBox="0 0 164 140">
                {[0.5, 1.0].map((lvl) => (
                  <Polygon
                    key={lvl}
                    points={flandersAxes
                      .map((_, i) => {
                        const p = compassPt(i, lvl);
                        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                      })
                      .join(' ')}
                    fill="none"
                    stroke={gridStroke}
                    strokeWidth={0.9}
                  />
                ))}
                <Polygon
                  points={flandersAxes
                    .map((ax, i) => {
                      const p = compassPt(i, ax.norm / ax.max);
                      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    })
                    .join(' ')}
                  fill={radarFocus === 'norm' ? ochre : 'none'}
                  fillOpacity={radarFocus === 'norm' ? 0.14 : 0}
                  stroke={ochre}
                  strokeWidth={radarFocus === 'norm' ? 2 : 1.3}
                  strokeOpacity={radarFocus === 'actual' ? 0.28 : 1}
                  strokeDasharray="3 2.5"
                />
                <Polygon
                  points={flandersAxes
                    .map((ax, i) => {
                      const p = compassPt(i, ax.val / ax.max);
                      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    })
                    .join(' ')}
                  fill={terracotta}
                  fillOpacity={radarFocus === 'norm' ? 0.06 : radarFocus === 'actual' ? 0.28 : 0.2}
                  stroke={terracotta}
                  strokeWidth={radarFocus === 'actual' ? 2.2 : 1.8}
                  strokeOpacity={radarFocus === 'norm' ? 0.3 : 1}
                />
                {flandersAxes.map((ax, i) => {
                  const pt = compassPt(i, ax.val / ax.max);
                  const lpPt = compassPt(i, 1.28, false);
                  const isFocused = selectedAxisCode === ax.code;
                  return (
                    <React.Fragment key={ax.code}>
                      {radarFocus !== 'norm' ? (
                        <>
                          {isFocused ? (
                            <Circle cx={pt.x} cy={pt.y} r={6.5} fill={terracotta} opacity={0.24} />
                          ) : null}
                          <Circle
                            cx={pt.x}
                            cy={pt.y}
                            r={isFocused ? 3.8 : 2.3}
                            fill={terracotta}
                            stroke="#FFFFFF"
                            strokeWidth={1}
                          />
                        </>
                      ) : null}
                      <SvgText
                        x={lpPt.x}
                        y={lpPt.y + 3}
                        textAnchor="middle"
                        fontSize={8.5}
                        fontWeight="700"
                        fill={isFocused ? colors.accent : colors.textMuted}>
                        {ax.code}
                      </SvgText>
                    </React.Fragment>
                  );
                })}
              </Svg>

              <View style={{ flex: 1, gap: 6 }}>
                <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                  轻点图例聚焦图层
                </Text>
                {(
                  [
                    { key: 'actual', label: '实测轮廓', swatch: terracotta },
                    { key: 'norm', label: '常模标尺', swatch: ochre },
                    { key: 'both', label: '双层叠加', swatch: pine },
                  ] as const
                ).map((item) => {
                  const active = radarFocus === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        triggerSelectionHaptic();
                        setRadarFocus(item.key);
                      }}
                      style={[
                        styles.radarTogglePill,
                        {
                          backgroundColor: active ? colors.canvasPlain : 'transparent',
                          borderColor: active ? colors.accentBorder : 'transparent',
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <View style={[styles.legendSwatch, { backgroundColor: item.swatch }]} />
                      <Text
                        style={[
                          typography.caption2,
                          {
                            color: active ? colors.text : colors.textMuted,
                            fontWeight: active ? '700' : '500',
                          },
                        ]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
                <Text
                  numberOfLines={2}
                  style={[
                    typography.caption2,
                    { color: colors.textMuted, lineHeight: 15, fontVariant: ['tabular-nums'] },
                  ]}>
                  {activeAxis
                    ? `${activeAxis.label}：${activeAxis.fmt}（${activeAxis.val >= activeAxis.norm ? '+' : ''}${(activeAxis.val - activeAxis.norm).toFixed(2)}）`
                    : weakestAxis
                      ? `最需提升：${weakestAxis.label}（${weakestAxis.fmt}）`
                      : ''}
                </Text>
              </View>
            </View>

            {fl.summary ? (
              <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                {fl.summary}
              </Text>
            ) : null}
          </View>
        </Card>
        );
      })() : null}

      {/* 8. S-T Interaction Curve & Interactive Rt-Ch Teaching Mode Quadrant */}
      {st ? (() => {
        const safeRt = Math.max(0, Math.min(1, num(st.rt, 0.5)));
        const chCap = Math.min(1, 2 * safeRt, 2 * (1 - safeRt));
        const safeCh = Math.max(0, Math.min(chCap, num(st.ch, 0.3)));
        const detectedMode: RtChQuadrantKey =
          safeRt >= 0.7
            ? 'lecture'
            : safeRt <= 0.3
              ? 'practice'
              : safeCh >= 0.4
                ? 'dialogue'
                : 'mixed';
        const activeQuadrant: RtChQuadrantKey = selectedQuadrant ?? detectedMode;
        const activeQuadInfo = RT_CH_QUADRANT_INFO[activeQuadrant];
        const quadPolygons: Record<RtChQuadrantKey, string> = {
          dialogue: '48,63.2 68,14 88,63.2',
          mixed: '48,96 48,63.2 88,63.2 88,96',
          practice: '18,96 48,46.8 48,96',
          lecture: '88,96 88,46.8 118,96',
        };
        return (
        <Card variant="surface" padding="md">
          <View style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>S-T 轨迹与 Rt-Ch 模式</Text>
              <Pill label={st.mode_label || RT_CH_QUADRANT_INFO[detectedMode].label} tone="accent" size="sm" />
            </View>

            <View style={styles.stGrid}>
              {/* Left: S-T Polyline (uniform 80x80 square matching 45-degree diagonal) */}
              <View style={[styles.stBox, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                  S-T 师生曲线
                </Text>
                <Svg width={132} height={116} viewBox="0 0 132 116">
                  <Line x1={22} y1={16} x2={22} y2={96} stroke={gridStroke} strokeWidth={1} />
                  <Line x1={22} y1={96} x2={106} y2={96} stroke={gridStroke} strokeWidth={1} />
                  <Line x1={22} y1={96} x2={102} y2={16} stroke={ochre} strokeDasharray="3 3" strokeWidth={1} />
                  {(() => {
                    const pts = Array.isArray(st.st_points) ? st.st_points : [];
                    const maxT = Math.max(1, ...pts.map((p) => num(p.t, 0)));
                    const maxS = Math.max(1, ...pts.map((p) => num(p.s, 0)));
                    const scale = Math.max(maxT, maxS);
                    const poly = pts
                      .map((p) => `${(22 + (num(p.t, 0) / scale) * 80).toFixed(1)},${(96 - (num(p.s, 0) / scale) * 80).toFixed(1)}`)
                      .join(' ');
                    return poly ? <Polyline points={poly} fill="none" stroke={pine} strokeWidth={2.2} /> : null;
                  })()}
                  <SvgText x={12} y={20} fontSize={9} fill={colors.textDim}>S</SvgText>
                  <SvgText x={112} y={108} textAnchor="end" fontSize={9} fill={colors.textDim}>T</SvgText>
                </Svg>
              </View>

              {/* Right: Rt-Ch Triangle Quadrant with highlighted active zone */}
              <View style={[styles.stBox, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                  Rt-Ch 教学模式象限
                </Text>
                <Svg width={132} height={116} viewBox="0 0 132 116">
                  <Polygon points="18,96 68,14 118,96" fill={slate} fillOpacity={0.07} stroke={gridStroke} strokeWidth={1.2} />
                  <Polygon points={quadPolygons[activeQuadrant]} fill={terracotta} fillOpacity={0.14} />
                  <Line x1={48} y1={96} x2={48} y2={46.8} stroke={gridStroke} strokeDasharray="2 2" strokeWidth={1} />
                  <Line x1={88} y1={96} x2={88} y2={46.8} stroke={gridStroke} strokeDasharray="2 2" strokeWidth={1} />
                  <Line x1={48} y1={63.2} x2={88} y2={63.2} stroke={gridStroke} strokeDasharray="2 2" strokeWidth={1} />
                  <SvgText x={68} y={40} textAnchor="middle" fontSize={8.5} fontWeight={activeQuadrant === 'dialogue' ? '700' : '400'} fill={activeQuadrant === 'dialogue' ? terracotta : colors.textDim}>对话</SvgText>
                  <SvgText x={68} y={84} textAnchor="middle" fontSize={8.5} fontWeight={activeQuadrant === 'mixed' ? '700' : '400'} fill={activeQuadrant === 'mixed' ? terracotta : colors.textDim}>混合</SvgText>
                  <SvgText x={31} y={91} textAnchor="middle" fontSize={8} fontWeight={activeQuadrant === 'practice' ? '700' : '400'} fill={activeQuadrant === 'practice' ? terracotta : colors.textDim}>练习</SvgText>
                  <SvgText x={105} y={91} textAnchor="middle" fontSize={8} fontWeight={activeQuadrant === 'lecture' ? '700' : '400'} fill={activeQuadrant === 'lecture' ? terracotta : colors.textDim}>讲授</SvgText>
                  <Circle cx={18 + safeRt * 100} cy={96 - safeCh * 82} r={8} fill={terracotta} opacity={0.22} />
                  <Circle cx={18 + safeRt * 100} cy={96 - safeCh * 82} r={4.5} fill={terracotta} stroke="#FFFFFF" strokeWidth={1.2} />
                  <SvgText x={68} y={110} textAnchor="middle" fontSize={9} fill={colors.textMuted}>
                    Rt={safeRt.toFixed(2)} · Ch={safeCh.toFixed(2)}
                  </SvgText>
                </Svg>
              </View>
            </View>

            {/* Interactive 4-Quadrant Inspector Chips */}
            <View style={styles.quadChipRow}>
              {(['dialogue', 'mixed', 'practice', 'lecture'] as const).map((qKey) => {
                const isSelected = activeQuadrant === qKey;
                const isDetected = detectedMode === qKey;
                return (
                  <Pressable
                    key={qKey}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => {
                      triggerSelectionHaptic();
                      setSelectedQuadrant((prev) => (prev === qKey ? null : qKey));
                    }}
                    style={[
                      styles.quadChip,
                      {
                        backgroundColor: isSelected ? colors.accentSoft : colors.surfaceSoft,
                        borderColor: isSelected ? colors.accentBorder : colors.separator,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption2,
                        {
                          color: isSelected ? colors.accent : colors.textMuted,
                          fontWeight: isSelected ? '700' : '500',
                        },
                      ]}>
                      {RT_CH_QUADRANT_INFO[qKey].label}
                      {isDetected ? '·本课' : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View
              style={[
                styles.chartReadoutBar,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.separator,
                  borderRadius: radii.sm,
                },
              ]}>
              <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 17, flex: 1 }]}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>
                  {activeQuadInfo.label}（{activeQuadInfo.rule}）：
                </Text>
                {activeQuadInfo.desc}
              </Text>
            </View>

            {st.comment ? (
              <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                {st.comment}
              </Text>
            ) : null}
          </View>
        </Card>
        );
      })() : null}

      {/* 9. Full Key Questions List with Tap-to-Seek */}
      {qa && qa.key_questions && qa.key_questions.length > 0 ? (
        <View style={{ gap: 8 }}>
          <SectionHeader title={`课堂提问清单（${qa.key_questions.length} 条 · 点时间戳跳播）`} />
          {qa.key_questions.map((q, idx) => (
            <Card key={idx} variant="surface" padding="md">
              <View style={{ gap: 8 }}>
                <View style={styles.qHeader}>
                  <View style={styles.qPills}>
                    {q.time_label ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          onJumpToTimeLabel?.(q.time_label!);
                        }}
                        style={[
                          styles.timeChip,
                          { backgroundColor: colors.accentSoft, borderRadius: radii.pill },
                        ]}>
                        <SymbolIcon name="play.fill" size={9} color={colors.accent} />
                        <Text
                          style={[
                            typography.caption2,
                            { color: colors.accent, fontWeight: '700', fontVariant: ['tabular-nums'] },
                          ]}>
                          {q.time_label}
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pill label={q.bloom} tone="accent" size="sm" />
                    <Pill label={q.four_mat} tone="neutral" size="sm" />
                    {q.ire ? <Pill label={q.ire} tone="neutral" size="sm" /> : null}
                    {typeof q.score === 'number' ? (
                      <Pill
                        label={`${q.score}分`}
                        tone={q.score >= 80 ? 'success' : 'neutral'}
                        size="sm"
                      />
                    ) : null}
                  </View>
                </View>

                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600', lineHeight: 21 }]}>
                  「{q.quote}」
                </Text>
                {q.evaluation ? (
                  <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
                    点评：{q.evaluation}
                  </Text>
                ) : null}
                {q.suggestion ? (
                  <View
                    style={[
                      styles.suggestionBox,
                      {
                        backgroundColor: colors.successSoft,
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <Text style={[typography.caption1, { color: pine, fontWeight: '600', lineHeight: 18 }]}>
                      追问建议：{q.suggestion}
                    </Text>
                  </View>
                ) : null}
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      {/* 10. Actionable Interaction Suggestions */}
      {suggestions.length > 0 ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 10 }}>
            <Text style={[typography.headline, { color: colors.text }]}>下节课互动优化建议</Text>
            {suggestions.map((item, idx) => (
              <View
                key={idx}
                style={[
                  styles.suggestRow,
                  idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator, paddingTop: 10 },
                ]}>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
                  {idx + 1}. {item.title}
                </Text>
                <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                  {item.suggestion}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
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
  stdQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginTop: 4,
  },
  stdInviteBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  stdInviteCard: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  stdInviteTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rescorePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  expandAllChip: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  stdDimBox: {
    padding: 10,
    gap: 8,
  },
  statusBadge: {
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  miniBarBg: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  subMiniBarBg: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  miniBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  subToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingTop: 2,
  },
  subScoresWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: 9,
    gap: 8,
  },
  subScoreRow: {
    gap: 4,
  },
  subLevelPill: {
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  manageStdLink: {
    alignItems: 'flex-end',
    paddingTop: 2,
  },
  stackBarWrap: {
    height: 11,
    borderRadius: 6,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  legendGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  legendTile: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  legendSwatch: {
    width: 8,
    height: 8,
    borderRadius: 2.5,
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  funnelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  funnelTrack: {
    flex: 1,
    height: 9,
    borderRadius: 4,
    overflow: 'hidden',
  },
  retentionTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    minWidth: 50,
    alignItems: 'center',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpiTile: {
    width: '48%',
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 3,
  },
  stepCapsule: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    borderRadius: 6,
  },
  trioRow: {
    flexDirection: 'row',
    gap: 8,
  },
  trioTile: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 10,
    gap: 2,
  },
  bloomGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  bloomCell: {
    width: '31.5%',
    padding: 8,
    gap: 4,
  },
  normTrack: {
    height: 9,
    borderRadius: 4,
    position: 'relative',
    overflow: 'visible',
  },
  normMarker: {
    position: 'absolute',
    top: -3,
    bottom: -3,
    width: 2.5,
    borderRadius: 2,
    marginLeft: -1,
  },
  compassStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 8,
  },
  flandersAxisRow: {
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  radarTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  svgInteractiveHost: {
    position: 'relative',
    width: '100%',
  },
  pulseHitLayer: {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
    bottom: 18,
  },
  pulseHitCol: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: '8%',
  },
  chartReadoutBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  quadChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  quadChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  reconBox: {
    gap: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  stGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  stBox: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    gap: 4,
  },
  qHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  qPills: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  timeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  suggestionBox: {
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  suggestRow: {
    gap: 4,
  },
});
