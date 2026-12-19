// M94: 60-Second Pre-Class On-Stage Card (#1) + Longitudinal Class Trends Radar (#4)
import { type Href, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { triggerHeadlessJob } from '@/api/headlessJobs';
import { useClassTrendsAndPreClassQuery } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  SegmentedControl,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface PreClassOnStageCardProps {
  className?: string;
  defaultExpanded?: boolean;
  onOpenChatWithPrompt: (prompt: string) => void;
}

export function PreClassOnStageCard({
  className,
  defaultExpanded = false,
  onOpenChatWithPrompt,
}: PreClassOnStageCardProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { workspaceId } = useSession();
  const { showToast } = useToast();
  const router = useRouter();
  const query = useClassTrendsAndPreClassQuery({ className });
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [radarExpanded, setRadarExpanded] = useState(false);
  const [radarTab, setRadarTab] = useState<'slip' | 'rise' | 'stubborn'>('slip');
  const [submittingWarmup, setSubmittingWarmup] = useState(false);
  const [callOnRotation, setCallOnRotation] = useState(0);

  const data = query.data;
  const callOnPool = data?.preclass_brief?.call_on_pool;
  const canRotateCallOn = Boolean(
    callOnPool &&
      ((callOnPool.quiet?.length ?? 0) > 1 ||
        (callOnPool.praise?.length ?? 0) > 1 ||
        (callOnPool.foundation?.length ?? 0) > 1),
  );
  const activeCallOnSuggestions = useMemo(() => {
    const base = data?.preclass_brief?.call_on_suggestions ?? [];
    const pool = data?.preclass_brief?.call_on_pool;
    if (callOnRotation === 0 || !pool) return base;
    const picked: typeof base = [];
    const usedIds = new Set<string>();
    const pickFromList = (list: typeof base | undefined) => {
      if (!list || list.length === 0) return;
      for (let offset = 0; offset < list.length; offset += 1) {
        const candidate = list[(callOnRotation + offset) % list.length];
        if (candidate && !usedIds.has(candidate.student_id)) {
          usedIds.add(candidate.student_id);
          picked.push(candidate);
          return;
        }
      }
    };
    pickFromList(pool.quiet);
    pickFromList(pool.praise);
    pickFromList(pool.foundation);
    return picked.length > 0 ? picked : base;
  }, [callOnRotation, data?.preclass_brief?.call_on_pool, data?.preclass_brief?.call_on_suggestions]);

  if (!data) return null;

  const { preclass_brief: brief, trends } = data;
  const hasMeaningfulContent =
    brief.review_topics.length > 0 ||
    brief.call_on_suggestions.length > 0 ||
    trends.tracked_students > 0;
  if (!hasMeaningfulContent) return null;

  const slipCount = trends.silent_slippers.length;
  const riseCount = trends.rising_stars.length;
  const stubbornCount = trends.stubborn_topics.length;

  return (
    <Card variant={expanded ? 'elevated' : 'surface'} padding={expanded ? 'md' : 'sm'}>
      <View style={{ gap: spacing.sm }}>
        {/* Header — Compact 1-Row Summary When Collapsed So Home Never Stacks Competing Hero Cards */}
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            triggerSelectionHaptic();
            setExpanded((v) => !v);
          }}
          style={styles.rowBetween}>
          <View style={styles.titleRow}>
            <SymbolIcon name="bolt.fill" size={14} color={colors.accent} />
            <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
              课前 60 秒上场卡
            </Text>
          </View>
          <View style={styles.pillRow}>
            <Pill label={`${brief.class_name} · ${brief.subject}`} tone="neutral" />
            <Pill label={brief.slot_label} tone="accent" />
            <SymbolIcon
              name={expanded ? 'chevron.up' : 'chevron.down'}
              size={12}
              color={colors.textDim}
            />
          </View>
        </Pressable>

        {!expanded ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerSelectionHaptic();
              setExpanded(true);
            }}>
            <Text numberOfLines={1} style={[typography.caption1, { color: colors.textMuted }]}>
              {brief.review_topics.length > 0
                ? `回讲：${brief.review_topics.map((t) => t.topic).slice(0, 2).join('、')}`
                : '点此展开本节回讲重点、分层点名与趋势雷达'}
              {slipCount > 0 ? ` · 关注滑坡 ${slipCount} 人` : ''}
            </Text>
          </Pressable>
        ) : (
          <>

        {/* Last lesson carryover if present */}
        {brief.last_lesson_carryover ? (
          <View
            style={[
              styles.carryoverBox,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.separator,
                borderRadius: radii.md,
              },
            ]}>
            <SymbolIcon name="waveform" size={13} color={colors.textMuted} />
            <Text
              numberOfLines={2}
              style={[typography.caption1, { color: colors.textMuted, flex: 1, lineHeight: 17 }]}>
              上节衔接（{brief.last_lesson_carryover.title}）：{brief.last_lesson_carryover.summary}
            </Text>
          </View>
        ) : null}

        {/* Top 2 Review Topics */}
        {brief.review_topics.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
              本节回讲重点（Top {brief.review_topics.length}）
            </Text>
            {brief.review_topics.map((t) => (
              <View
                key={`${t.subject}-${t.topic}`}
                style={[
                  styles.topicItem,
                  {
                    backgroundColor: colors.surfaceSoft,
                    borderColor: t.is_stubborn ? colors.accent : colors.separator,
                    borderRadius: radii.md,
                  },
                ]}>
                <View style={styles.rowBetween}>
                  <Text
                    numberOfLines={1}
                    style={[typography.footnote, { color: colors.text, fontWeight: '700', flex: 1 }]}>
                    {t.topic}
                  </Text>
                  <View style={styles.pillRow}>
                    {t.is_stubborn ? <Pill label="反复失分" tone="accent" /> : null}
                    {t.weak_count > 0 ? (
                      <Pill label={`${t.weak_count}人待补`} tone="neutral" />
                    ) : null}
                    {t.avg_score_pct !== null ? (
                      <Pill label={`均分${t.avg_score_pct}%`} tone="neutral" />
                    ) : null}
                  </View>
                </View>
                <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                  {t.tip}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* 3 Layered Call-on Suggestions */}
        {activeCallOnSuggestions.length > 0 ? (
          <View style={{ gap: 6 }}>
            <View style={styles.rowBetween}>
              <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700', flex: 1 }]}>
                本节分层互动点名建议（点击直达档案）
              </Text>
              {canRotateCallOn ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="换一组互动点名候选"
                  onPress={() => {
                    triggerSelectionHaptic();
                    setCallOnRotation((v) => v + 1);
                  }}
                  style={({ pressed }) => [
                    styles.rotateBtn,
                    {
                      backgroundColor: pressed ? colors.accentSoft : colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <SymbolIcon name="arrow.triangle.2.circlepath" size={11} color={colors.accent} />
                  <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                    换一组人
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <View style={{ gap: 6 }}>
              {activeCallOnSuggestions.map((c) => (
                <Pressable
                  key={`${c.role}-${c.student_id}`}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    router.push(`/student/${encodeURIComponent(c.student_id)}` as Href);
                  }}
                  style={({ pressed }) => [
                    styles.callOnRow,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.separator,
                      borderRadius: radii.md,
                      opacity: pressed ? 0.72 : 1,
                    },
                  ]}>
                  <View style={styles.rowBetween}>
                    <View style={styles.titleRow}>
                      <Pill
                        label={c.role_label}
                        tone={c.role === 'gentle_foundation' ? 'accent' : 'neutral'}
                      />
                      <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                        {c.name}
                      </Text>
                    </View>
                    <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                      {c.question_level}
                    </Text>
                  </View>
                  <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                    {c.reason}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {/* 2-minute blackboard warmup + Action row */}
        <View
          style={[
            styles.warmupBox,
            {
              backgroundColor: colors.accentSoft,
              borderColor: colors.accent,
              borderRadius: radii.md,
            },
          ]}>
          <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
            {brief.warmup_title}
          </Text>
          <Text style={[typography.caption2, { color: colors.text, lineHeight: 17 }]}>
            {brief.warmup_outline}
          </Text>
        </View>

        <View style={styles.actionRow}>
          <View style={{ flex: 1 }}>
            <Button
              title={submittingWarmup ? '后台生成中…' : '一键出课前热身 PDF'}
              icon="doc.richtext"
              size="sm"
              loading={submittingWarmup}
              disabled={submittingWarmup}
              fullWidth
              onPress={() => {
                triggerLightHaptic();
                if (!workspaceId) {
                  onOpenChatWithPrompt(brief.warmup_prompt);
                  return;
                }
                setSubmittingWarmup(true);
                void triggerHeadlessJob({
                  workspaceId,
                  jobKind: 'warmup_pdf',
                  title: `${brief.class_name || className || '本班'} 课前热身单`,
                  prompt: brief.warmup_prompt,
                  className: brief.class_name || className,
                  subject: brief.subject || undefined,
                })
                  .then(() => {
                    triggerSuccessHaptic();
                    showToast('已在后台生成课前热身单，做好后顶部横幅一键预览打印', 'success');
                  })
                  .catch((err) => {
                    triggerErrorHaptic();
                    showToast(err instanceof Error ? err.message : '后台启动失败，请重试');
                  })
                  .finally(() => setSubmittingWarmup(false));
              }}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerSelectionHaptic();
              setRadarExpanded((v) => !v);
            }}
            style={({ pressed }) => [
              styles.radarToggleBtn,
              {
                backgroundColor: radarExpanded ? colors.accentSoft : colors.surfaceSoft,
                borderColor: radarExpanded ? colors.accent : colors.border,
                borderRadius: radii.md,
                opacity: pressed ? 0.72 : 1,
              },
            ]}>
            <SymbolIcon
              name="chart.line.uptrend.xyaxis"
              size={13}
              color={radarExpanded ? colors.accent : colors.text}
            />
            <Text
              style={[
                typography.caption1,
                { color: radarExpanded ? colors.accent : colors.text, fontWeight: '600' },
              ]}>
              趋势雷达{slipCount + riseCount > 0 ? ` (${slipCount + riseCount})` : ''}
            </Text>
          </Pressable>
        </View>

        {/* Expandable M94 Longitudinal Trends Radar (#4) */}
        {radarExpanded ? (
          <View
            style={[
              styles.radarPanel,
              {
                borderTopColor: colors.separator,
                paddingTop: spacing.sm,
                gap: spacing.sm,
              },
            ]}>
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              {trends.summary_line}
            </Text>
            <SegmentedControl
              value={radarTab}
              onChange={(next) => {
                triggerSelectionHaptic();
                setRadarTab(next as 'slip' | 'rise' | 'stubborn');
              }}
              options={[
                { value: 'slip', label: `隐形滑坡 (${slipCount})` },
                { value: 'rise', label: `进步黑马 (${riseCount})` },
                { value: 'stubborn', label: `顽固点 (${stubbornCount})` },
              ]}
            />

            {radarTab === 'slip' ? (
              slipCount === 0 ? (
                <Text style={[typography.caption2, { color: colors.textDim }]}>
                  近期暂无连续下滑 ≥8% 的预警学生，班级整体稳健。
                </Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {trends.silent_slippers.slice(0, 6).map((st) => (
                    <Pressable
                      key={`slip-${st.student_id}`}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        router.push(`/student/${encodeURIComponent(st.student_id)}` as Href);
                      }}
                      style={[
                        styles.trendRow,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.separator,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <View style={styles.rowBetween}>
                        <View style={styles.titleRow}>
                          <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                            {st.name}
                          </Text>
                          {st.is_middle_tier_hidden ? (
                            <Pill label="隐形滑坡" tone="accent" />
                          ) : null}
                        </View>
                        <Text style={[typography.caption1, { color: colors.danger, fontWeight: '700' }]}>
                          {st.prev_avg}% → {st.recent_avg}% ({st.delta_pct}%)
                        </Text>
                      </View>
                      {typeof st.slope_per_exam === 'number' || typeof st.confidence === 'number' ? (
                        <View style={styles.pillRow}>
                          {typeof st.slope_per_exam === 'number' ? (
                            <Pill
                              label={`斜率 ${st.slope_per_exam > 0 ? '+' : ''}${st.slope_per_exam}/次`}
                              tone={st.slope_per_exam < 0 ? 'danger' : 'neutral'}
                            />
                          ) : null}
                          {typeof st.confidence === 'number' ? (
                            <Pill
                              label={`置信 ${st.confidence}%`}
                              tone={st.confidence >= 75 ? 'accent' : 'neutral'}
                            />
                          ) : null}
                        </View>
                      ) : null}
                      <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                        {st.reason}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )
            ) : radarTab === 'rise' ? (
              riseCount === 0 ? (
                <Text style={[typography.caption2, { color: colors.textDim }]}>
                  同步 2 次以上作业后，连续提分 ≥8% 的进步黑马将自动浮现在这里。
                </Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {trends.rising_stars.slice(0, 6).map((st) => (
                    <Pressable
                      key={`rise-${st.student_id}`}
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        router.push(`/student/${encodeURIComponent(st.student_id)}` as Href);
                      }}
                      style={[
                        styles.trendRow,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.separator,
                          borderRadius: radii.md,
                        },
                      ]}>
                      <View style={styles.rowBetween}>
                        <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                          {st.name}
                        </Text>
                        <Text style={[typography.caption1, { color: colors.success, fontWeight: '700' }]}>
                          {st.prev_avg}% → {st.recent_avg}% (+{st.delta_pct}%)
                        </Text>
                      </View>
                      {typeof st.slope_per_exam === 'number' || typeof st.confidence === 'number' ? (
                        <View style={styles.pillRow}>
                          {typeof st.slope_per_exam === 'number' ? (
                            <Pill
                              label={`斜率 ${st.slope_per_exam > 0 ? '+' : ''}${st.slope_per_exam}/次`}
                              tone={st.slope_per_exam > 0 ? 'success' : 'neutral'}
                            />
                          ) : null}
                          {typeof st.confidence === 'number' ? (
                            <Pill
                              label={`置信 ${st.confidence}%`}
                              tone={st.confidence >= 75 ? 'accent' : 'neutral'}
                            />
                          ) : null}
                        </View>
                      ) : null}
                      <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                        {st.reason}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )
            ) : stubbornCount === 0 ? (
              <Text style={[typography.caption2, { color: colors.textDim }]}>
                暂无反复出现低分的顽固知识点。
              </Text>
            ) : (
              <View style={{ gap: 6 }}>
                {trends.stubborn_topics.map((tp) => (
                  <View
                    key={`stub-${tp.subject}-${tp.topic}`}
                    style={[
                      styles.trendRow,
                      {
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.separator,
                        borderRadius: radii.md,
                      },
                    ]}>
                    <View style={styles.rowBetween}>
                      <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                        {tp.subject} · {tp.topic}
                      </Text>
                      <Pill label={`复现${tp.repeat_appearances}次 · ${tp.weak_count}人待补`} tone="accent" />
                    </View>
                    <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                      {tp.teaching_tip}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        ) : null}
          </>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
  },
  carryoverBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  topicItem: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  callOnRow: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  rotateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  warmupBox: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  radarToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 36,
    borderWidth: StyleSheet.hairlineWidth,
  },
  radarPanel: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  trendRow: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
});
