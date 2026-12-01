// M58: Full Seewo-Reference Depth Classroom Analytics + School Evaluation Standard Scorecard
// 100% grounded in real audio acoustics + real transcript (ZERO fabricated camera/eye-tracking numbers!).
// Visualizations:
//   0. 本校/集团课堂评价标准逐项达标卡（如 心动课堂3.0，置顶）
//   1. 课堂时间分配细粒度行为泳道图 (SVG timeline capsules + duration breakdown)
//   2. PTA 教学过程模型时间轴（华东师大模型 8 维泳道图）
//   3. 学习行为分布与平均知识留存率（学习金字塔 7 层 SVG 柱图）
//   4. 讲授语速与节奏指标 + 课堂流程重构分段条
//   5. 新课标与核心素养落实分析
//   6. 提问有效性分析（时间散点图 + IRE 问答分布 + 布鲁姆 6 级柱图 + 4MAT 环图 + 教师理答 5 分类环图 + 候答/应答）
//   7. 弗兰德斯 5 维互动分析雷达图 (SVG Radar vs 参考常模)
//   8. S-T 师生互动曲线 & Rt-Ch 教学模式象限图 (SVG)
//   9. 真实课堂全量提问清单（点 [MM:SS] 直接跳转回听！）

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import type { ClassroomTeachingAnalysis } from '@/api';
import { useTheme } from '@/theme';
import { Card, Pill, SectionHeader, SymbolIcon, triggerLightHaptic } from '@/ui';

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

function DonutMini({
  items,
  centerTop,
  centerBottom,
  trackBg,
  textColor,
  mutedColor,
}: {
  items: { key: string; label: string; count: number; color: string }[];
  centerTop: string;
  centerBottom: string;
  trackBg: string;
  textColor: string;
  mutedColor: string;
}) {
  const total = items.reduce((s, x) => s + x.count, 0);
  const r = 38;
  const circ = 2 * Math.PI * r;
  let acc = 0;

  return (
    <View style={styles.donutRow}>
      <Svg width={104} height={104} viewBox="0 0 104 104">
        <Circle cx={52} cy={52} r={r} stroke={trackBg} strokeWidth={13} fill="none" />
        {total > 0
          ? items
              .filter((x) => x.count > 0)
              .map((seg) => {
                const frac = seg.count / Math.max(1, total);
                const dash = frac * circ;
                const strokeDashoffset = -acc;
                acc += dash;
                return (
                  <Circle
                    key={seg.key}
                    cx={52}
                    cy={52}
                    r={r}
                    stroke={seg.color}
                    strokeWidth={13}
                    fill="none"
                    strokeDasharray={`${dash} ${circ - dash}`}
                    strokeDashoffset={strokeDashoffset}
                    origin="52, 52"
                    rotation={-90}
                  />
                );
              })
          : null}
        <SvgText
          x={52}
          y={50}
          textAnchor="middle"
          fontSize={15}
          fontWeight="700"
          fill={textColor}>
          {centerTop}
        </SvgText>
        <SvgText x={52} y={65} textAnchor="middle" fontSize={10} fill={mutedColor}>
          {centerBottom}
        </SvgText>
      </Svg>

      <View style={{ flex: 1, gap: 7 }}>
        {items.map((seg) => {
          const pct = total > 0 ? Math.round((seg.count / total) * 100) : 0;
          return (
            <View key={seg.key} style={styles.rowBetween}>
              <View style={[styles.legendLeft, { flexShrink: 1 }]}>
                <View style={[styles.legendDot, { backgroundColor: seg.color }]} />
                <Text numberOfLines={1} style={{ fontSize: 12, color: textColor, flexShrink: 1 }}>
                  {seg.label}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: mutedColor, fontVariant: ['tabular-nums'] }}>
                {seg.count} 次 · {pct}%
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
  const { colors, isDark, radii, spacing, typography } = useTheme();

  if (!analysis || (!analysis.time_distribution && !analysis.speech_metrics && !analysis.question_analysis)) {
    return (
      <Card variant="soft" padding="lg">
        <View style={{ alignItems: 'center', gap: 8, paddingVertical: 14 }}>
          <SymbolIcon name="chart.bar.xaxis" size={26} color={colors.textDim} />
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
            暂未生成全维度课堂分析
          </Text>
          <Text style={[typography.caption1, { color: colors.textMuted, textAlign: 'center' }]}>
            云端后台完成转写后，将自动生成 PTA 过程、学习金字塔、提问散点、弗兰德斯雷达、S-T 象限与本校评价标准打分。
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
                  : '导入学校/集团评价标准（如心动课堂3.0）'}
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

  const trackBg = isDark ? '#2C2F36' : '#DDD6C7';
  const gridStroke = isDark ? '#454852' : '#B8B0A0';
  const green = '#10B981';
  const cyan = '#0EA5E9';
  const purple = '#8B5CF6';
  const amber = '#F59E0B';
  const rose = '#EC4899';
  const teal = '#14B8A6';
  const indigo = '#6366F1';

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
        { key: 'remember', label: '记忆', count: qa.bloom_counts?.remember || 0, color: green, tier: 'low' },
        { key: 'understand', label: '理解', count: qa.bloom_counts?.understand || 0, color: cyan, tier: 'low' },
        { key: 'apply', label: '应用', count: qa.bloom_counts?.apply || 0, color: purple, tier: 'low' },
        { key: 'analyze', label: '分析', count: qa.bloom_counts?.analyze || 0, color: rose, tier: 'high' },
        { key: 'evaluate', label: '评价', count: qa.bloom_counts?.evaluate || 0, color: amber, tier: 'high' },
        { key: 'create', label: '创造', count: qa.bloom_counts?.create || 0, color: teal, tier: 'high' },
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
        { key: 'what', label: '是何问题', count: qa.four_mat_counts?.what || 0, color: green },
        { key: 'how', label: '如何问题', count: qa.four_mat_counts?.how || 0, color: purple },
        { key: 'what_if', label: '若何问题', count: qa.four_mat_counts?.what_if || 0, color: amber },
        { key: 'why', label: '为何问题', count: qa.four_mat_counts?.why || 0, color: cyan },
      ]
    : [];
  const fourTotal = fourMatItems.reduce((s, x) => s + x.count, 0);

  const ireItems = qa?.ire_counts
    ? [
        { key: 'normal', label: '常规问答', count: qa.ire_counts.normal || 0, color: cyan },
        { key: 'follow_up', label: '深度追问', count: qa.ire_counts.follow_up || 0, color: green },
        { key: 'think_then_answer', label: '思考再答', count: qa.ire_counts.think_then_answer || 0, color: purple },
        { key: 'no_response', label: '无响应', count: qa.ire_counts.no_response || 0, color: amber },
      ]
    : [];
  const ireTotal = ireItems.reduce((s, x) => s + x.count, 0);

  const feedbackItems = qa?.feedback_counts
    ? [
        { key: 'simple_praise', label: '简单肯定', count: qa.feedback_counts.simple_praise || 0, color: cyan },
        { key: 'specific_praise', label: '针对肯定', count: qa.feedback_counts.specific_praise || 0, color: green },
        { key: 'encourage', label: '激励启发', count: qa.feedback_counts.encourage || 0, color: purple },
        { key: 'repeat', label: '复述回应', count: qa.feedback_counts.repeat || 0, color: amber },
        { key: 'negative', label: '否定纠偏', count: qa.feedback_counts.negative || 0, color: rose },
      ]
    : [];
  const fbTotal = feedbackItems.reduce((s, x) => s + x.count, 0);

  const cps = sm?.chars_per_sec ?? 0;
  const cpsRatio = Math.max(0.03, Math.min(0.97, cps / 8));

  const behaviorPalette = [green, cyan, purple, amber, indigo, teal];
  const ptaPalette = [cyan, green, purple, amber, indigo, teal, rose, '#64748B'];

  const bins = td?.timeline_bins ?? [];
  const fallbackLanes: {
    label: string;
    pct: number;
    sec: number;
    color: string;
    modes: ('teacher' | 'student' | 'discuss' | 'silence')[];
  }[] = td
    ? [
        { label: '教师讲授', pct: td.teacher_pct, sec: td.teacher_sec, color: green, modes: ['teacher'] },
        { label: '师生互动', pct: td.interaction_pct, sec: td.interaction_sec, color: cyan, modes: ['student', 'discuss'] },
        { label: '安静思考', pct: td.silence_pct, sec: td.silence_sec, color: purple, modes: ['silence'] },
      ]
    : [];

  // Flanders 5-axis Radar geometry
  const flandersAxes = fl
    ? [
        { label: '启发/指导', val: num(fl.id_ratio, 0), norm: 3.14, max: 4.5, fmt: num(fl.id_ratio, 0).toFixed(2) },
        { label: '学生稳态', val: num(fl.pssr, 0), norm: 0.83, max: 1.0, fmt: num(fl.pssr, 0).toFixed(2) },
        { label: '教学内容', val: num(fl.ccr, 0), norm: 0.85, max: 1.0, fmt: num(fl.ccr, 0).toFixed(2) },
        { label: '学生发言', val: num(fl.pir, 0), norm: 0.70, max: 1.0, fmt: num(fl.pir, 0).toFixed(2) },
        { label: '教师提问', val: num(fl.tqr, 0), norm: 0.68, max: 1.0, fmt: num(fl.tqr, 0).toFixed(2) },
      ]
    : [];
  const radarCx = 150;
  const radarCy = 114;
  const radarR = 68;
  const radarPt = (idx: number, ratio: number, clampToUnit = true) => {
    const ang = -Math.PI / 2 + (idx * 2 * Math.PI) / 5;
    const r = clampToUnit ? Math.max(0.08, Math.min(1, num(ratio, 0))) : num(ratio, 1);
    return {
      x: radarCx + Math.cos(ang) * radarR * r,
      y: radarCy + Math.sin(ang) * radarR * r,
    };
  };

  return (
    <View style={{ gap: spacing.md }}>
      {/* 0. Active School / Group Classroom Standard Rubric Scorecard (e.g. 心动课堂3.0!) */}
      {stdEvals.length > 0 ? (
        <View style={{ gap: 10 }}>
          {stdEvals.map((se, seIdx) => (
            <Card key={`${se.skill_id}-${seIdx}`} variant="surface" padding="md">
              <View style={{ gap: 12 }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <SymbolIcon name="sparkles" size={14} color={colors.accent} />
                      <Text style={[typography.headline, { color: colors.text, flexShrink: 1 }]}>
                        本校标准：{se.standard_name}
                      </Text>
                    </View>
                    {se.school_or_group ? (
                      <Text style={[typography.caption2, { color: colors.textDim }]}>
                        {se.school_or_group} · 专属教研 Skill 自动对照评估
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Text
                      style={[
                        typography.title2,
                        {
                          color:
                            num(se.overall_score, 0) >= 85
                              ? green
                              : num(se.overall_score, 0) >= 70
                                ? colors.accent
                                : amber,
                          fontWeight: '800',
                          fontVariant: ['tabular-nums'],
                        },
                      ]}>
                      {Math.round(num(se.overall_score, 0))}
                      <Text style={{ fontSize: 12, fontWeight: '600' }}> 分</Text>
                    </Text>
                    <Pill
                      label={se.overall_verdict || '评估完成'}
                      tone={num(se.overall_score, 0) >= 80 ? 'success' : 'accent'}
                      size="sm"
                    />
                  </View>
                </View>

                {se.summary ? (
                  <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                    {se.summary}
                  </Text>
                ) : null}

                <View style={{ gap: 10 }}>
                  {(Array.isArray(se.dimensions) ? se.dimensions : []).map((d, idx) => {
                    const dimScore = Math.max(0, Math.min(100, Math.round(num(d.score, 0))));
                    const toneColor =
                      d.status === '达标' ? green : d.status === '部分达标' ? amber : rose;
                    return (
                      <View
                        key={`${d.name}-${idx}`}
                        style={[
                          styles.stdDimBox,
                          { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
                        ]}>
                        <View style={styles.rowBetween}>
                          <Text
                            style={[
                              typography.caption1,
                              { color: colors.text, fontWeight: '700', flex: 1 },
                            ]}>
                            {idx + 1}. {d.name}
                            {d.weight ? ` (权重 ${num(d.weight, 0)})` : ''}
                          </Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text
                              style={[
                                typography.caption1,
                                { color: toneColor, fontWeight: '700', fontVariant: ['tabular-nums'] },
                              ]}>
                              {dimScore}分
                            </Text>
                            <View
                              style={[
                                styles.statusBadge,
                                { backgroundColor: isDark ? '#22252D' : '#FFFFFF', borderColor: toneColor },
                              ]}>
                              <Text style={{ fontSize: 10, fontWeight: '700', color: toneColor }}>
                                {d.status}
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
          ))}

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
                  : '接入本校/集团课堂评价标准（如心动课堂3.0）'}
              </Text>
              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                一份标准同时用于审教案、生成教案与课堂实录逐项评估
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

      {/* 1. Classroom Time Allocation Swimlanes (Granular behavior_timeline or acoustic fallback) */}
      {bt.length > 0 || td ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>课堂时间分配</Text>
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
                        <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                          {lane.label}
                        </Text>
                        <Text
                          style={[
                            typography.caption1,
                            { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                          ]}>
                          {fmtMinSec(lane.sec)} · {pctClamped}%
                        </Text>
                      </View>
                      <Svg width="100%" height={13} viewBox="0 0 300 13" preserveAspectRatio="none">
                        <Rect x={0} y={1} width={300} height={11} rx={5.5} fill={trackBg} />
                        {segs.length > 0
                          ? segs.map((sg, sIdx) => {
                              const sMin = Math.max(0, num(sg.start_min, 0));
                              const eMin = Math.max(sMin, num(sg.end_min, sMin));
                              const x = Math.max(0, Math.min(296, (sMin / totalMin) * 300));
                              const rawW = Math.max(4, ((eMin - sMin) / totalMin) * 300);
                              const w = Math.max(0, Math.min(300 - x, rawW));
                              if (w <= 0) return null;
                              return <Rect key={sIdx} x={x} y={1} width={w} height={11} rx={4} fill={col} />;
                            })
                          : pctClamped > 0 ? (
                              <Rect x={0} y={1} width={Math.max(4, (pctClamped / 100) * 300)} height={11} rx={5.5} fill={col} />
                            ) : null}
                      </Svg>
                    </View>
                  );
                })}
                <View style={styles.rowBetween}>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>0 min</Text>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>
                    {Math.round(totalMinLabel / 2)} min
                  </Text>
                  <Text style={[typography.caption2, { color: colors.textDim }]}>{totalMinLabel} min</Text>
                </View>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {fallbackLanes.map((lane) => (
                  <View key={lane.label} style={{ gap: 4 }}>
                    <View style={styles.rowBetween}>
                      <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                        {lane.label}
                      </Text>
                      <Text
                        style={[
                          typography.caption1,
                          { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                        ]}>
                        {fmtMinSec(lane.sec)} · {num(lane.pct, 0)}%
                      </Text>
                    </View>
                    <Svg width="100%" height={13} viewBox="0 0 300 13" preserveAspectRatio="none">
                      <Rect x={0} y={1} width={300} height={11} rx={5.5} fill={trackBg} />
                      {bins.length >= 4 ? (
                        bins.map((b, idx) => {
                          if (!lane.modes.includes(b.mode)) return null;
                          const segW = Math.max(3, 300 / bins.length - 1);
                          const x = (idx / bins.length) * 300;
                          return <Rect key={idx} x={x} y={1} width={Math.max(0, Math.min(300 - x, segW))} height={11} rx={3} fill={lane.color} />;
                        })
                      ) : (
                        <Rect
                          x={0}
                          y={1}
                          width={Math.max(4, Math.min(300, Math.round((num(lane.pct, 0) / 100) * 300)))}
                          height={11}
                          rx={5.5}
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

      {/* 2. PTA Teaching Process Model Swimlanes */}
      {pta.length > 0 ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>PTA 教学过程模型</Text>
              <Pill label="教学活动轨迹" tone="neutral" size="sm" />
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
                        <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                          {lane.label}
                        </Text>
                        <Text
                          style={[
                            typography.caption2,
                            { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                          ]}>
                          {fmtMinSec(lane.sec)} · {pctClamped}%
                        </Text>
                      </View>
                      <Svg width="100%" height={11} viewBox="0 0 300 11" preserveAspectRatio="none">
                        <Rect x={0} y={1} width={300} height={9} rx={4.5} fill={trackBg} />
                        {segs.length > 0
                          ? segs.map((sg, sIdx) => {
                              const sMin = Math.max(0, num(sg.start_min, 0));
                              const eMin = Math.max(sMin, num(sg.end_min, sMin));
                              const x = Math.max(0, Math.min(296, (sMin / totalMin) * 300));
                              const rawW = Math.max(4, ((eMin - sMin) / totalMin) * 300);
                              const w = Math.max(0, Math.min(300 - x, rawW));
                              if (w <= 0) return null;
                              return <Rect key={sIdx} x={x} y={1} width={w} height={9} rx={3.5} fill={col} />;
                            })
                          : pctClamped > 0 ? (
                              <Rect x={0} y={1} width={Math.max(4, (pctClamped / 100) * 300)} height={9} rx={4.5} fill={col} />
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

      {/* 3. Learning Pyramid (7-Tier Learning Behavior & Estimated Retention Rate) */}
      {lp && Array.isArray(lp.tiers) && lp.tiers.length > 0 ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>学习行为与知识留存率</Text>
              <Pill
                label={`估算留存 ${num(lp.estimated_retention_pct, 0)}%`}
                tone={num(lp.estimated_retention_pct, 0) >= 30 ? 'success' : 'accent'}
                size="sm"
              />
            </View>

            <View style={styles.kpiGrid}>
              <View style={[styles.kpiTile, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>被动学习占比</Text>
                <Text style={[typography.headline, { color: cyan, fontVariant: ['tabular-nums'] }]}>
                  {num(lp.passive_pct, 0)}%
                </Text>
              </View>
              <View style={[styles.kpiTile, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>主动学习占比</Text>
                <Text style={[typography.headline, { color: green, fontVariant: ['tabular-nums'] }]}>
                  {num(lp.active_pct, 0)}%
                </Text>
              </View>
            </View>

            <Svg width="100%" height={152} viewBox="0 0 350 152">
              {lp.tiers.slice(0, 7).map((tier, idx) => {
                const maxBarH = 82;
                const pctClamped = Math.max(0, Math.min(100, num(tier.pct, 0)));
                const barH = Math.max(4, Math.round((pctClamped / 100) * maxBarH));
                const cx = 26 + idx * 49.5;
                const barY = 104 - barH;
                const col = tier.kind === 'active' ? green : cyan;
                const shortLabel =
                  tier.label === '教给他人' ? '教他人' : String(tier.label || '').slice(0, 3);
                return (
                  <React.Fragment key={`${tier.label}-${idx}`}>
                    <SvgText
                      x={cx}
                      y={barY - 5}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight="600"
                      fill={colors.textMuted}>
                      {Math.round(pctClamped)}%
                    </SvgText>
                    <Rect x={cx - 10} y={barY} width={20} height={barH} rx={5} fill={col} />
                    <SvgText x={cx} y={122} textAnchor="middle" fontSize={10} fill={colors.text}>
                      {shortLabel}
                    </SvgText>
                    <SvgText x={cx} y={138} textAnchor="middle" fontSize={9} fill={colors.textDim}>
                      留存{Math.round(num(tier.retention_rate, 0))}%
                    </SvgText>
                  </React.Fragment>
                );
              })}
            </Svg>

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
                    <Text style={[typography.headline, { color: colors.accent, fontVariant: ['tabular-nums'] }]}>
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
                    <Svg width="100%" height={20} viewBox="0 0 300 20">
                      <Rect x={0} y={6} width={300} height={8} rx={4} fill={trackBg} />
                      <Rect x={112.5} y={6} width={112.5} height={8} rx={4} fill={isDark ? '#14532D' : '#BBF7D0'} />
                      <Circle cx={Math.round(cpsRatio * 300)} cy={10} r={6} fill={green} />
                    </Svg>
                    <View style={styles.rowBetween}>
                      <Text style={[typography.caption2, { color: colors.textDim }]}>0 字/秒</Text>
                      <Text style={[typography.caption2, { color: green, fontWeight: '600' }]}>
                        推荐授课语速 3~6 字/秒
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
                    { label: '课前与课中链接', level: pr.pre_in_level, score: pr.pre_in_score },
                    { label: '课中与课后链接', level: pr.in_post_level, score: pr.in_post_score },
                  ].map((row) => (
                    <View key={row.label} style={{ gap: 4 }}>
                      <View style={styles.rowBetween}>
                        <Text style={[typography.caption1, { color: colors.text }]}>{row.label}</Text>
                        <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                          {row.level}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 5 }}>
                        {[1, 2, 3].map((seg) => (
                          <View
                            key={seg}
                            style={{
                              flex: 1,
                              height: 6,
                              borderRadius: 3,
                              backgroundColor: seg <= num(row.score, 2) ? colors.accent : trackBg,
                            }}
                          />
                        ))}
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

      {/* 6. Questioning Effectiveness Scatter Plot + IRE + Bloom + 4MAT + Feedback 5-Types */}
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
                <Text style={[typography.headline, { color: green, fontVariant: ['tabular-nums'] }]}>
                  {bloomHighPct}%
                </Text>
              </View>
            </View>

            {qa.summary ? (
              <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                {qa.summary}
              </Text>
            ) : null}

            {/* Scatter Plot over Lesson Time */}
            {(qa.scatter_points?.length ?? 0) > 0 ? (
              <View style={{ gap: 4 }}>
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  提问有效性时间分布（0 ~ {totalMinLabel} 分钟）
                </Text>
                <Svg width="100%" height={134} viewBox="0 0 310 134">
                  {[100, 75, 50, 25].map((scoreTick) => {
                    const y = 14 + ((100 - scoreTick) / 100) * 94;
                    return (
                      <React.Fragment key={scoreTick}>
                        <Line x1={30} y1={y} x2={298} y2={y} stroke={gridStroke} strokeDasharray="3 3" strokeWidth={1} />
                        <SvgText x={24} y={y + 3} textAnchor="end" fontSize={9} fill={colors.textDim}>
                          {scoreTick}
                        </SvgText>
                      </React.Fragment>
                    );
                  })}
                  <Line x1={30} y1={108} x2={298} y2={108} stroke={gridStroke} strokeWidth={1} />
                  {(qa.scatter_points ?? []).map((pt, idx) => {
                    const ptMin = Math.min(totalMin, Math.max(0, num(pt.minute, 0)));
                    const ptScore = Math.min(100, Math.max(0, num(pt.score, 0)));
                    const cx = 34 + (ptMin / totalMin) * 260;
                    const cy = 14 + ((100 - ptScore) / 100) * 94;
                    const col = ptScore >= 80 ? green : ptScore >= 65 ? cyan : amber;
                    return <Circle key={idx} cx={cx} cy={cy} r={4.5} fill={col} opacity={0.9} />;
                  })}
                  <SvgText x={32} y={124} fontSize={9} fill={colors.textDim}>0分</SvgText>
                  <SvgText x={164} y={124} textAnchor="middle" fontSize={9} fill={colors.textDim}>
                    {Math.round(totalMinLabel / 2)}分
                  </SvgText>
                  <SvgText x={296} y={124} textAnchor="end" fontSize={9} fill={colors.textDim}>
                    {totalMinLabel}分
                  </SvgText>
                </Svg>
              </View>
            ) : null}

            {/* Bloom 6-level Bar Chart */}
            {bloomTotal > 0 ? (
              <View style={{ gap: 6 }}>
                <View style={styles.rowBetween}>
                  <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                    布鲁姆认知层级（初阶 {bloomLowPct}% · 高阶 {bloomHighPct}%）
                  </Text>
                </View>
                <Svg width="100%" height={138} viewBox="0 0 312 138">
                  {bloomItems.map((item, idx) => {
                    const pct = Math.round((item.count / Math.max(1, bloomTotal)) * 100);
                    const maxBarH = 78;
                    const barH = Math.max(4, Math.round((pct / 100) * maxBarH));
                    const cx = 26 + idx * 52;
                    const barY = 104 - barH;
                    return (
                      <React.Fragment key={item.key}>
                        <SvgText x={cx} y={barY - 5} textAnchor="middle" fontSize={10} fontWeight="600" fill={colors.textMuted}>
                          {pct}%
                        </SvgText>
                        <Rect x={cx - 11} y={barY} width={22} height={barH} rx={5} fill={item.color} />
                        <SvgText x={cx} y={124} textAnchor="middle" fontSize={11} fill={colors.textMuted}>
                          {item.label}
                        </SvgText>
                      </React.Fragment>
                    );
                  })}
                </Svg>
              </View>
            ) : null}

            {/* IRE Q&A Pattern Donut */}
            {ireTotal > 0 ? (
              <View style={{ gap: 8 }}>
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  IRE 师生问答模式分布
                </Text>
                <DonutMini
                  items={ireItems}
                  centerTop={String(ireTotal)}
                  centerBottom="问答轮次"
                  trackBg={trackBg}
                  textColor={colors.text}
                  mutedColor={colors.textMuted}
                />
              </View>
            ) : null}

            {/* 4MAT Donut */}
            {fourTotal > 0 ? (
              <View style={{ gap: 8 }}>
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  4MAT 四何问题结构
                </Text>
                <DonutMini
                  items={fourMatItems}
                  centerTop={String(fourTotal)}
                  centerBottom="四何分布"
                  trackBg={trackBg}
                  textColor={colors.text}
                  mutedColor={colors.textMuted}
                />
              </View>
            ) : null}

            {/* Teacher Feedback 5-Type Donut */}
            {fbTotal > 0 ? (
              <View style={{ gap: 8 }}>
                <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  教师理答评价类型（5 类）
                </Text>
                <DonutMini
                  items={feedbackItems}
                  centerTop={String(fbTotal)}
                  centerBottom="理答次数"
                  trackBg={trackBg}
                  textColor={colors.text}
                  mutedColor={colors.textMuted}
                />
              </View>
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* 7. Flanders 5-Dimension Interaction Radar Chart */}
      {fl && flandersAxes.length === 5 ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>弗兰德斯互动分析</Text>
              <Pill label="5 维对比常模" tone="neutral" size="sm" />
            </View>

            <View style={{ alignItems: 'center' }}>
              <Svg width={300} height={228} viewBox="0 0 300 228">
                {[0.33, 0.66, 1.0].map((lvl) => (
                  <Polygon
                    key={lvl}
                    points={flandersAxes
                      .map((_, i) => {
                        const p = radarPt(i, lvl);
                        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                      })
                      .join(' ')}
                    fill="none"
                    stroke={gridStroke}
                    strokeWidth={1}
                  />
                ))}
                {flandersAxes.map((_, i) => {
                  const p = radarPt(i, 1);
                  return <Line key={i} x1={radarCx} y1={radarCy} x2={p.x} y2={p.y} stroke={gridStroke} strokeWidth={1} />;
                })}
                {/* Reference Norm dashed polygon */}
                <Polygon
                  points={flandersAxes
                    .map((ax, i) => {
                      const p = radarPt(i, ax.norm / ax.max);
                      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    })
                    .join(' ')}
                  fill="none"
                  stroke={amber}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                />
                {/* Actual Lesson filled polygon */}
                <Polygon
                  points={flandersAxes
                    .map((ax, i) => {
                      const p = radarPt(i, ax.val / ax.max);
                      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    })
                    .join(' ')}
                  fill={cyan}
                  fillOpacity={0.22}
                  stroke={cyan}
                  strokeWidth={2}
                />
                {flandersAxes.map((ax, i) => {
                  const p = radarPt(i, ax.val / ax.max);
                  const lpPt = radarPt(i, 1.26, false);
                  return (
                    <React.Fragment key={ax.label}>
                      <Circle cx={p.x} cy={p.y} r={3.5} fill={cyan} />
                      <SvgText
                        x={lpPt.x}
                        y={lpPt.y + 3}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight="600"
                        fill={colors.text}>
                        {ax.label}
                      </SvgText>
                    </React.Fragment>
                  );
                })}
              </Svg>
            </View>

            <View style={styles.flLegendRow}>
              <View style={styles.legendLeft}>
                <View style={[styles.legendDot, { backgroundColor: cyan }]} />
                <Text style={[typography.caption2, { color: colors.textMuted }]}>本节实测</Text>
              </View>
              <View style={styles.legendLeft}>
                <View style={[styles.legendDot, { backgroundColor: amber }]} />
                <Text style={[typography.caption2, { color: colors.textMuted }]}>常模参考</Text>
              </View>
            </View>

            <View style={styles.chipWrap}>
              {flandersAxes.map((ax) => (
                <View
                  key={ax.label}
                  style={[styles.flChip, { backgroundColor: colors.surfaceSoft, borderRadius: radii.sm }]}>
                  <Text style={[typography.caption2, { color: colors.text, fontVariant: ['tabular-nums'] }]}>
                    {ax.label} {ax.fmt} <Text style={{ color: colors.textDim }}>(常模 {ax.norm})</Text>
                  </Text>
                </View>
              ))}
            </View>

            {fl.summary ? (
              <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                {fl.summary}
              </Text>
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* 8. S-T Interaction Curve & Rt-Ch Teaching Mode Quadrant */}
      {st ? (() => {
        const safeRt = Math.max(0, Math.min(1, num(st.rt, 0.5)));
        const chCap = Math.min(1, 2 * safeRt, 2 * (1 - safeRt));
        const safeCh = Math.max(0, Math.min(chCap, num(st.ch, 0.3)));
        return (
        <Card variant="surface" padding="md">
          <View style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>S-T 与 Rt-Ch 教学模式</Text>
              <Pill label={st.mode_label || '混合型'} tone="accent" size="sm" />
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
                  {/* 45-degree ideal diagonal: (22, 96) -> (102, 16) */}
                  <Line x1={22} y1={96} x2={102} y2={16} stroke={amber} strokeDasharray="3 3" strokeWidth={1} />
                  {(() => {
                    const pts = Array.isArray(st.st_points) ? st.st_points : [];
                    const maxT = Math.max(1, ...pts.map((p) => num(p.t, 0)));
                    const maxS = Math.max(1, ...pts.map((p) => num(p.s, 0)));
                    const scale = Math.max(maxT, maxS);
                    const poly = pts
                      .map((p) => `${(22 + (num(p.t, 0) / scale) * 80).toFixed(1)},${(96 - (num(p.s, 0) / scale) * 80).toFixed(1)}`)
                      .join(' ');
                    return poly ? <Polyline points={poly} fill="none" stroke={cyan} strokeWidth={2.2} /> : null;
                  })()}
                  <SvgText x={12} y={20} fontSize={9} fill={colors.textDim}>S</SvgText>
                  <SvgText x={112} y={108} textAnchor="end" fontSize={9} fill={colors.textDim}>T</SvgText>
                </Svg>
              </View>

              {/* Right: Rt-Ch Triangle Quadrant */}
              <View style={[styles.stBox, { backgroundColor: colors.surfaceSoft, borderRadius: radii.md }]}>
                <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                  Rt-Ch 象限落点
                </Text>
                <Svg width={132} height={116} viewBox="0 0 132 116">
                  {/* Standard Rt-Ch valid triangle: (0,0) -> (0.5,1) -> (1,0) */}
                  <Polygon points="18,96 68,14 118,96" fill={cyan} fillOpacity={0.08} stroke={gridStroke} strokeWidth={1.2} />
                  {/* Quadrant dividers: Rt=0.3 (x=48), Rt=0.7 (x=88), Ch=0.4 strictly between Rt=0.3 and Rt=0.7 */}
                  <Line x1={48} y1={96} x2={48} y2={46.8} stroke={gridStroke} strokeDasharray="2 2" strokeWidth={1} />
                  <Line x1={88} y1={96} x2={88} y2={46.8} stroke={gridStroke} strokeDasharray="2 2" strokeWidth={1} />
                  <Line x1={48} y1={63.2} x2={88} y2={63.2} stroke={gridStroke} strokeDasharray="2 2" strokeWidth={1} />
                  <SvgText x={68} y={40} textAnchor="middle" fontSize={8.5} fill={colors.textDim}>对话</SvgText>
                  <SvgText x={68} y={84} textAnchor="middle" fontSize={8.5} fill={colors.textDim}>混合</SvgText>
                  <SvgText x={31} y={91} textAnchor="middle" fontSize={8} fill={colors.textDim}>练习</SvgText>
                  <SvgText x={105} y={91} textAnchor="middle" fontSize={8} fill={colors.textDim}>讲授</SvgText>
                  {/* Current Class Dot */}
                  <Circle
                    cx={18 + safeRt * 100}
                    cy={96 - safeCh * 82}
                    r={5}
                    fill={colors.accent}
                  />
                  <SvgText x={68} y={110} textAnchor="middle" fontSize={9} fill={colors.textMuted}>
                    Rt={safeRt.toFixed(2)} · Ch={safeCh.toFixed(2)}
                  </SvgText>
                </Svg>
              </View>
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
                        backgroundColor: isDark ? '#172521' : '#ECFDF5',
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <Text style={[typography.caption1, { color: green, fontWeight: '600', lineHeight: 18 }]}>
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
  stdDimBox: {
    padding: 10,
    gap: 6,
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
  miniBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  manageStdLink: {
    alignItems: 'flex-end',
    paddingTop: 2,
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
  reconBox: {
    gap: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  donutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  flLegendRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
  },
  flChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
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
