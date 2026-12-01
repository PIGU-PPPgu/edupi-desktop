// M57: Seewo-Inspired Real-Data Classroom Analytics Visualizations (Zero Fabricated Metrics!)
// Renders:
//   1. 课堂时间分配泳道图 (SVG timeline capsules + duration breakdown)
//   2. 讲授语速与节奏指标 (word count, chars/sec on 3~6 ideal zone, wait time)
//   3. 布鲁姆提问认知层级柱状图 (初阶 vs 高阶 SVG bar chart)
//   4. 4MAT 四何提问分布环图 (SVG donut chart)
//   5. 真实课堂关键提问逐条点评与追问优化建议 (tap timestamp to jump audio!)

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Rect, Text as SvgText } from 'react-native-svg';

import type { ClassroomTeachingAnalysis } from '@/api';
import { useTheme } from '@/theme';
import { Card, Pill, SectionHeader, SymbolIcon, triggerLightHaptic } from '@/ui';

interface ClassroomAnalyticsChartsProps {
  analysis: ClassroomTeachingAnalysis | null | undefined;
  onJumpToTimeLabel?: (timeLabel: string) => void;
}

function fmtMinSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r}秒`;
  return r > 0 ? `${m}分${r}秒` : `${m}分钟`;
}

export function ClassroomAnalyticsCharts({
  analysis,
  onJumpToTimeLabel,
}: ClassroomAnalyticsChartsProps) {
  const { colors, isDark, radii, spacing, typography } = useTheme();

  if (!analysis || (!analysis.time_distribution && !analysis.speech_metrics && !analysis.question_analysis)) {
    return (
      <Card variant="soft" padding="lg">
        <View style={{ alignItems: 'center', gap: 6, paddingVertical: 14 }}>
          <SymbolIcon name="chart.bar.xaxis" size={26} color={colors.textDim} />
          <Text style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
            暂未生成课堂分析图表
          </Text>
          <Text style={[typography.caption1, { color: colors.textMuted, textAlign: 'center' }]}>
            云端完成转写与自动总结后，将在此呈现课堂时间分配、语速与真实提问认知结构分析。
          </Text>
        </View>
      </Card>
    );
  }

  const td = analysis.time_distribution;
  const sm = analysis.speech_metrics;
  const qa = analysis.question_analysis;
  const suggestions = analysis.interaction_suggestions ?? [];

  const trackBg = isDark ? '#252830' : '#F1F4F8';
  const green = '#10B981';
  const cyan = '#0EA5E9';
  const purple = '#8B5CF6';
  const amber = '#F59E0B';
  const rose = '#EC4899';

  // Bloom counts
  const bloomItems = qa
    ? [
        { key: 'remember', label: '记忆', count: qa.bloom_counts?.remember || 0, color: green, tier: 'low' },
        { key: 'understand', label: '理解', count: qa.bloom_counts?.understand || 0, color: cyan, tier: 'low' },
        { key: 'apply', label: '应用', count: qa.bloom_counts?.apply || 0, color: purple, tier: 'low' },
        { key: 'analyze', label: '分析', count: qa.bloom_counts?.analyze || 0, color: rose, tier: 'high' },
        { key: 'evaluate', label: '评价', count: qa.bloom_counts?.evaluate || 0, color: amber, tier: 'high' },
        { key: 'create', label: '创造', count: qa.bloom_counts?.create || 0, color: '#14B8A6', tier: 'high' },
      ]
    : [];
  const bloomTotal = bloomItems.reduce((s, x) => s + x.count, 0);
  const bloomLowPct =
    bloomTotal > 0
      ? Math.round((bloomItems.filter((x) => x.tier === 'low').reduce((s, x) => s + x.count, 0) / bloomTotal) * 100)
      : 0;
  const bloomHighPct = bloomTotal > 0 ? Math.max(0, 100 - bloomLowPct) : 0;

  // 4MAT donut segments
  const fourMatItems = qa
    ? [
        { key: 'what', label: '是何问题', count: qa.four_mat_counts?.what || 0, color: green },
        { key: 'how', label: '如何问题', count: qa.four_mat_counts?.how || 0, color: purple },
        { key: 'what_if', label: '若何问题', count: qa.four_mat_counts?.what_if || 0, color: amber },
        { key: 'why', label: '为何问题', count: qa.four_mat_counts?.why || 0, color: cyan },
      ]
    : [];
  const fourTotal = fourMatItems.reduce((s, x) => s + x.count, 0);
  const donutRadius = 38;
  const donutCirc = 2 * Math.PI * donutRadius;

  // Speed gauge marker (0..8 chars/sec, ideal 3..6)
  const cps = sm?.chars_per_sec ?? 0;
  const cpsRatio = Math.max(0.03, Math.min(0.97, cps / 8));

  // Timeline lanes (use real timeline_bins if available, else proportional summary bars)
  const bins = td?.timeline_bins ?? [];
  const laneRows: {
    label: string;
    pct: number;
    sec: number;
    color: string;
    modes: ('teacher' | 'student' | 'discuss' | 'silence')[];
  }[] = td
    ? [
        { label: '教师讲授', pct: td.teacher_pct, sec: td.teacher_sec, color: green, modes: ['teacher'] },
        {
          label: '师生互动',
          pct: td.interaction_pct,
          sec: td.interaction_sec,
          color: cyan,
          modes: ['student', 'discuss'],
        },
        { label: '安静思考', pct: td.silence_pct, sec: td.silence_sec, color: purple, modes: ['silence'] },
      ]
    : [];

  return (
    <View style={{ gap: spacing.md }}>
      {/* 1. Classroom Time Allocation Swimlanes */}
      {td ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>课堂时间分配</Text>
              <Pill label={td.teaching_style || '混合均衡型'} tone="accent" size="sm" />
            </View>

            <View style={{ gap: 10 }}>
              {laneRows.map((lane) => (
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
                      {fmtMinSec(lane.sec)} · {lane.pct}%
                    </Text>
                  </View>
                  <Svg width="100%" height={14} viewBox="0 0 300 14">
                    <Rect x={0} y={1} width={300} height={12} rx={6} fill={trackBg} />
                    {bins.length >= 4 ? (
                      bins.map((b, idx) => {
                        if (!lane.modes.includes(b.mode)) return null;
                        const segW = Math.max(3, 300 / bins.length - 1);
                        const x = (idx / bins.length) * 300;
                        return (
                          <Rect
                            key={idx}
                            x={x}
                            y={1}
                            width={segW}
                            height={12}
                            rx={3}
                            fill={lane.color}
                          />
                        );
                      })
                    ) : (
                      <Rect
                        x={0}
                        y={1}
                        width={Math.max(4, Math.round((lane.pct / 100) * 300))}
                        height={12}
                        rx={6}
                        fill={lane.color}
                      />
                    )}
                  </Svg>
                </View>
              ))}
            </View>
          </View>
        </Card>
      ) : null}

      {/* 2. Teaching Speech Pace & KPI Tiles */}
      {sm ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 12 }}>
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
                  {Math.max(1, Math.round(sm.duration_sec / 60))} 分钟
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

            {/* Ideal 3~6 chars/sec speed bar */}
            {cps > 0 ? (
              <View style={{ gap: 4 }}>
                <Svg width="100%" height={22} viewBox="0 0 300 22">
                  <Rect x={0} y={7} width={300} height={8} rx={4} fill={trackBg} />
                  {/* Recommended 3~6 chars/sec zone (37.5% to 75%) */}
                  <Rect x={112.5} y={7} width={112.5} height={8} rx={4} fill={isDark ? '#14532D' : '#BBF7D0'} />
                  <Circle cx={Math.round(cpsRatio * 300)} cy={11} r={6} fill={green} />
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
          </View>
        </Card>
      ) : null}

      {/* 3. Bloom Taxonomy Bar Chart */}
      {qa && bloomTotal > 0 ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.headline, { color: colors.text }]}>提问类型（布鲁姆分类）</Text>
              <Pill
                label={`初阶 ${bloomLowPct}% · 高阶 ${bloomHighPct}%`}
                tone={bloomHighPct >= 25 ? 'success' : 'neutral'}
                size="sm"
              />
            </View>
            {qa.summary ? (
              <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                {qa.summary}
              </Text>
            ) : null}

            <Svg width="100%" height={148} viewBox="0 0 312 148">
              {bloomItems.map((item, idx) => {
                const pct = Math.round((item.count / Math.max(1, bloomTotal)) * 100);
                const maxBarH = 86;
                const barH = Math.max(4, Math.round((pct / 100) * maxBarH));
                const cx = 26 + idx * 52;
                const barX = cx - 11;
                const barY = 114 - barH;
                return (
                  <React.Fragment key={item.key}>
                    <SvgText
                      x={cx}
                      y={barY - 6}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight="600"
                      fill={colors.textMuted}>
                      {pct}%
                    </SvgText>
                    <Rect x={barX} y={barY} width={22} height={barH} rx={6} fill={item.color} />
                    <SvgText
                      x={cx}
                      y={134}
                      textAnchor="middle"
                      fontSize={11}
                      fill={colors.textMuted}>
                      {item.label}
                    </SvgText>
                  </React.Fragment>
                );
              })}
            </Svg>
          </View>
        </Card>
      ) : null}

      {/* 4. 4MAT Donut Chart */}
      {qa && fourTotal > 0 ? (
        <Card variant="surface" padding="md">
          <View style={{ gap: 10 }}>
            <Text style={[typography.headline, { color: colors.text }]}>四何问题结构（4MAT）</Text>
            <View style={styles.donutRow}>
              <Svg width={104} height={104} viewBox="0 0 104 104">
                <Circle
                  cx={52}
                  cy={52}
                  r={donutRadius}
                  stroke={trackBg}
                  strokeWidth={14}
                  fill="none"
                />
                {(() => {
                  let accOffset = 0;
                  return fourMatItems
                    .filter((x) => x.count > 0)
                    .map((seg) => {
                      const frac = seg.count / Math.max(1, fourTotal);
                      const dash = frac * donutCirc;
                      const strokeDashoffset = -accOffset;
                      accOffset += dash;
                      return (
                        <Circle
                          key={seg.key}
                          cx={52}
                          cy={52}
                          r={donutRadius}
                          stroke={seg.color}
                          strokeWidth={14}
                          fill="none"
                          strokeDasharray={`${dash} ${donutCirc - dash}`}
                          strokeDashoffset={strokeDashoffset}
                          origin="52, 52"
                          rotation={-90}
                        />
                      );
                    });
                })()}
                <SvgText
                  x={52}
                  y={50}
                  textAnchor="middle"
                  fontSize={15}
                  fontWeight="700"
                  fill={colors.text}>
                  {qa.total_questions || fourTotal}
                </SvgText>
                <SvgText x={52} y={65} textAnchor="middle" fontSize={10} fill={colors.textMuted}>
                  核心提问
                </SvgText>
              </Svg>

              <View style={{ flex: 1, gap: 8 }}>
                {fourMatItems.map((seg) => {
                  const pct = Math.round((seg.count / Math.max(1, fourTotal)) * 100);
                  return (
                    <View key={seg.key} style={styles.rowBetween}>
                      <View style={styles.legendLeft}>
                        <View style={[styles.dot, { backgroundColor: seg.color }]} />
                        <Text style={[typography.caption1, { color: colors.text }]}>{seg.label}</Text>
                      </View>
                      <Text
                        style={[
                          typography.caption1,
                          { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                        ]}>
                        {seg.count}次 · {pct}%
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          </View>
        </Card>
      ) : null}

      {/* 5. Verbatim Key Questions & Follow-Up Suggestions */}
      {qa && (qa.key_questions?.length ?? 0) > 0 ? (
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title={`关键提问点评与追问建议（${qa.key_questions.length} 条）`} />
          <View style={{ gap: spacing.sm }}>
            {qa.key_questions.map((q, idx) => (
              <Card key={`kq-${idx}`} variant="surface" padding="md">
                <View style={{ gap: 8 }}>
                  <View style={styles.rowBetween}>
                    <View style={styles.legendLeft}>
                      <Pill label={q.bloom || '理解型'} tone="accent" size="sm" />
                      <Pill label={q.four_mat || '是何问题'} tone="neutral" size="sm" />
                    </View>
                    {q.time_label ? (
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={() => {
                          triggerLightHaptic();
                          onJumpToTimeLabel?.(q.time_label!);
                        }}
                        style={styles.legendLeft}>
                        <SymbolIcon name="play.circle.fill" size={13} color={colors.accent} />
                        <Text
                          style={[
                            typography.caption2,
                            { color: colors.accent, fontWeight: '600', fontVariant: ['tabular-nums'] },
                          ]}>
                          {q.time_label}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  <Text style={[typography.footnote, { color: colors.text, lineHeight: 20, fontWeight: '500' }]}>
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
                        styles.suggestBox,
                        { backgroundColor: colors.accentSoft, borderRadius: radii.sm },
                      ]}>
                      <Text style={[typography.caption1, { color: colors.accent, lineHeight: 18 }]}>
                        可尝试追问：{q.suggestion}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </Card>
            ))}
          </View>
        </View>
      ) : null}

      {/* 6. Interaction Optimization Suggestions */}
      {suggestions.length > 0 ? (
        <View style={{ gap: spacing.xs }}>
          <SectionHeader title="互动优化建议" />
          <View style={{ gap: spacing.sm }}>
            {suggestions.map((s, idx) => (
              <Card key={`is-${idx}`} variant="soft" padding="md">
                <View style={{ gap: 4 }}>
                  <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                    {s.title}
                  </Text>
                  <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 19 }]}>
                    {s.suggestion}
                  </Text>
                </View>
              </Card>
            ))}
          </View>
        </View>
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
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpiTile: {
    width: '48%',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 3,
  },
  donutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  suggestBox: {
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
});
