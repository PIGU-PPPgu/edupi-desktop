// M71: Multi-Agent Workflow Pipeline Card
// Visualizes real-time & completed multi-agent handoffs (Planner -> SymPy Verifier -> XeLaTeX/OMML Typesetter -> Visual Critic)
// using restrained Apple/Notion hairline geometry (zero left color stripes).
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';
import {
  BreathingDot,
  configureSpringLayout,
  Pill,
  SymbolIcon,
  triggerLightHaptic,
  useReducedMotion,
} from '@/ui';

export type WorkflowStageStatus = 'pending' | 'running' | 'done' | 'repaired' | 'skipped' | 'error';

export interface WorkflowStageItem {
  id: string;
  role: string;
  short_label: string;
  status: WorkflowStageStatus;
  elapsed_ms?: number;
  summary?: string;
  handoff_to?: string;
  handoff_label?: string;
  detail?: string;
}

export interface ChatWorkflowBlock {
  workflow_id: string;
  title: string;
  output_format?: 'latex_pdf' | 'word_docx';
  template_name?: string;
  status: 'running' | 'completed' | 'error';
  elapsed_ms?: number;
  page_count?: number;
  repair_rounds?: number;
  stages: WorkflowStageItem[];
}

const WORKFLOW_FENCE_RE = /```edupi-workflow\s*\n([\s\S]*?)\n```/gu;

export function extractWorkflowBlocksFromMarkdown(raw: string): {
  workflows: ChatWorkflowBlock[];
  cleanMarkdown: string;
} {
  if (!raw || !raw.includes('edupi-workflow')) {
    return { workflows: [], cleanMarkdown: raw };
  }
  const workflows: ChatWorkflowBlock[] = [];
  const cleanMarkdown = raw
    .replace(WORKFLOW_FENCE_RE, (_full, body: string) => {
      try {
        const parsed = JSON.parse(body.trim()) as Partial<ChatWorkflowBlock>;
        if (parsed && Array.isArray(parsed.stages) && parsed.stages.length > 0) {
          workflows.push({
            workflow_id: String(parsed.workflow_id || `wf-${workflows.length + 1}`),
            title: String(parsed.title || '多 Agent 教研协作流'),
            output_format: parsed.output_format === 'word_docx' ? 'word_docx' : 'latex_pdf',
            template_name: parsed.template_name ? String(parsed.template_name) : undefined,
            status:
              parsed.status === 'completed'
                ? 'completed'
                : parsed.status === 'error'
                  ? 'error'
                  : 'running',
            elapsed_ms:
              typeof parsed.elapsed_ms === 'number' && Number.isFinite(parsed.elapsed_ms)
                ? parsed.elapsed_ms
                : undefined,
            page_count:
              typeof parsed.page_count === 'number' && Number.isFinite(parsed.page_count)
                ? parsed.page_count
                : undefined,
            repair_rounds:
              typeof parsed.repair_rounds === 'number' && Number.isFinite(parsed.repair_rounds)
                ? parsed.repair_rounds
                : undefined,
            stages: parsed.stages
              .map((s, idx): WorkflowStageItem | null => {
                if (!s || typeof s !== 'object') return null;
                const role = String(s.role || '').trim();
                if (!role) return null;
                const st: WorkflowStageStatus =
                  s.status === 'running' ||
                  s.status === 'done' ||
                  s.status === 'repaired' ||
                  s.status === 'skipped' ||
                  s.status === 'error'
                    ? s.status
                    : 'pending';
                return {
                  id: String(s.id || `stage-${idx + 1}`),
                  role,
                  short_label: String(s.short_label || role.slice(0, 4)),
                  status: st,
                  elapsed_ms:
                    typeof s.elapsed_ms === 'number' && Number.isFinite(s.elapsed_ms)
                      ? s.elapsed_ms
                      : undefined,
                  summary: s.summary ? String(s.summary) : undefined,
                  handoff_to: s.handoff_to ? String(s.handoff_to) : undefined,
                  handoff_label: s.handoff_label ? String(s.handoff_label) : undefined,
                  detail: s.detail ? String(s.detail) : undefined,
                };
              })
              .filter((x): x is WorkflowStageItem => x !== null),
          });
        }
      } catch {
        // Ignore partial/malformed streaming JSON block cleanly
      }
      return '';
    })
    .replace(/\n{3,}/gu, '\n\n')
    .trim();

  return { workflows, cleanMarkdown };
}

function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function ChatWorkflowPipelineCard({
  workflow,
  isLive = false,
}: {
  workflow: ChatWorkflowBlock;
  isLive?: boolean;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const reducedMotion = useReducedMotion();
  const running = isLive || workflow.status === 'running';
  const [expanded, setExpanded] = useState(running);
  const [prevRunning, setPrevRunning] = useState(running);
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null);

  // Auto-expand while live, auto-collapse to sleek 1-line summary once finished
  if (prevRunning !== running) {
    setPrevRunning(running);
    setExpanded(running);
  }
  useEffect(() => {
    configureSpringLayout(reducedMotion);
  }, [reducedMotion, running]);

  const doneCount = workflow.stages.filter(
    (s) => s.status === 'done' || s.status === 'repaired',
  ).length;
  const activeStage = workflow.stages.find((s) => s.status === 'running');
  const formatBadge = workflow.output_format === 'word_docx' ? 'Word 原生公式' : 'XeLaTeX PDF';

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: running ? colors.accentBorder : colors.border,
          borderRadius: radii.lg,
        },
      ]}>
      {/* Header row */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={expanded ? '收起多 Agent 工作流' : '展开多 Agent 工作流'}
        onPress={() => {
          triggerLightHaptic();
          configureSpringLayout(reducedMotion);
          setExpanded((v) => !v);
        }}
        style={styles.headerRow}>
        <View style={styles.headerLeft}>
          {running ? (
            <BreathingDot size={7} color={colors.accent} />
          ) : (
            <SymbolIcon
              name={workflow.status === 'error' ? 'exclamationmark.circle.fill' : 'checkmark.circle.fill'}
              size={15}
              color={workflow.status === 'error' ? colors.danger : colors.success}
            />
          )}
          <View style={{ flex: 1, gap: 1 }}>
            <View style={styles.titleLine}>
              <Text
                numberOfLines={1}
                style={[typography.footnote, { color: colors.text, fontWeight: '600', flexShrink: 1 }]}>
                {running
                  ? activeStage
                    ? `${activeStage.role}工作中…`
                    : '多 Agent 协同出稿中…'
                  : `多 Agent 协同完成 · ${doneCount}/${workflow.stages.length} 环节`}
              </Text>
              <Pill label={formatBadge} tone={running ? 'accent' : 'neutral'} />
            </View>
            <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
              {[
                workflow.template_name ? `模板：${workflow.template_name}` : null,
                workflow.page_count ? `${workflow.page_count} 页` : null,
                workflow.repair_rounds && workflow.repair_rounds > 0
                  ? `自修复 ${workflow.repair_rounds} 次`
                  : null,
                workflow.elapsed_ms ? formatDuration(workflow.elapsed_ms) : null,
              ]
                .filter(Boolean)
                .join(' · ') || workflow.title}
            </Text>
          </View>
        </View>
        <SymbolIcon
          name={expanded ? 'chevron.up' : 'chevron.down'}
          size={12}
          color={colors.textMuted}
        />
      </Pressable>

      {/* Compact connected chain strip when collapsed */}
      {!expanded ? (
        <View style={[styles.chainStrip, { borderTopColor: colors.separator }]}>
          {workflow.stages.map((st, idx) => {
            const isDone = st.status === 'done' || st.status === 'repaired';
            const isErr = st.status === 'error';
            return (
              <React.Fragment key={st.id}>
                <View
                  style={[
                    styles.chainChip,
                    {
                      backgroundColor: isErr
                        ? colors.dangerSoft
                        : isDone
                          ? colors.surfaceSoft
                          : colors.surfaceSoft,
                      borderColor: isErr ? colors.danger : colors.border,
                      borderRadius: radii.sm,
                    },
                  ]}>
                  <SymbolIcon
                    name={
                      isErr
                        ? 'xmark'
                        : st.status === 'repaired'
                          ? 'arrow.triangle.2.circlepath'
                          : isDone
                            ? 'checkmark'
                            : 'circle'
                    }
                    size={9}
                    color={isErr ? colors.danger : isDone ? colors.success : colors.textDim}
                    weight="bold"
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      typography.caption2,
                      { color: isDone ? colors.text : colors.textMuted, fontWeight: '500' },
                    ]}>
                    {st.short_label}
                  </Text>
                </View>
                {idx < workflow.stages.length - 1 ? (
                  <SymbolIcon name="arrow.right" size={9} color={colors.textDim} />
                ) : null}
              </React.Fragment>
            );
          })}
        </View>
      ) : (
        /* Expanded connected agent handoff timeline */
        <View style={[styles.timelineWrap, { borderTopColor: colors.separator, gap: spacing.xs }]}>
          {workflow.stages.map((st, idx) => {
            const isLast = idx === workflow.stages.length - 1;
            const isRun = st.status === 'running';
            const isDone = st.status === 'done' || st.status === 'repaired';
            const isErr = st.status === 'error';
            const isOpen = selectedStageId === st.id;
            const canToggleDetail = Boolean(st.detail);

            return (
              <View key={st.id} style={styles.stageRow}>
                {/* Left timeline dot + vertical handoff rail */}
                <View style={styles.railCol}>
                  <View
                    style={[
                      styles.nodeDot,
                      {
                        borderColor: isRun
                          ? colors.accent
                          : isErr
                            ? colors.danger
                            : isDone
                              ? colors.success
                              : colors.border,
                        backgroundColor: isRun
                          ? colors.accentSoft
                          : isDone
                            ? colors.surface
                            : colors.surfaceSoft,
                      },
                    ]}>
                    {isRun ? (
                      <BreathingDot size={6} color={colors.accent} />
                    ) : isDone ? (
                      <SymbolIcon
                        name={st.status === 'repaired' ? 'arrow.triangle.2.circlepath' : 'checkmark'}
                        size={10}
                        color={colors.success}
                        weight="bold"
                      />
                    ) : isErr ? (
                      <SymbolIcon name="xmark" size={10} color={colors.danger} weight="bold" />
                    ) : (
                      <Text style={[styles.nodeNum, { color: colors.textDim }]}>{idx + 1}</Text>
                    )}
                  </View>
                  {!isLast ? (
                    <View
                      style={[
                        styles.railLine,
                        { backgroundColor: isDone ? colors.borderStrong : colors.separator },
                      ]}
                    />
                  ) : null}
                </View>

                {/* Right agent content + handoff pill */}
                <Pressable
                  disabled={!canToggleDetail}
                  onPress={() => {
                    if (!canToggleDetail) return;
                    triggerLightHaptic();
                    configureSpringLayout(reducedMotion);
                    setSelectedStageId((prev) => (prev === st.id ? null : st.id));
                  }}
                  style={[
                    styles.stageBody,
                    { paddingBottom: isLast ? 2 : 10 },
                  ]}>
                  <View style={styles.stageTopLine}>
                    <Text
                      numberOfLines={1}
                      style={[
                        typography.footnote,
                        {
                          color: isRun || isDone ? colors.text : colors.textMuted,
                          fontWeight: isRun || isDone ? '600' : '500',
                          flex: 1,
                        },
                      ]}>
                      {st.role}
                    </Text>
                    {st.elapsed_ms ? (
                      <Text style={[typography.caption2, { color: colors.textDim }]}>
                        {formatDuration(st.elapsed_ms)}
                      </Text>
                    ) : isRun ? (
                      <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                        执行中
                      </Text>
                    ) : null}
                  </View>

                  {st.summary ? (
                    <Text
                      style={[
                        typography.caption1,
                        {
                          color: isErr ? colors.danger : colors.textMuted,
                          lineHeight: 17,
                        },
                      ]}>
                      {st.summary}
                    </Text>
                  ) : null}

                  {st.handoff_label ? (
                    <View
                      style={[
                        styles.handoffPill,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <SymbolIcon
                        name="arrow.turn.down.right"
                        size={10}
                        color={isDone ? colors.accent : colors.textDim}
                      />
                      <Text
                        numberOfLines={1}
                        style={[typography.caption2, { color: colors.text, flexShrink: 1 }]}>
                        {st.handoff_to ? `移交 ${st.handoff_to}：` : ''}
                        {st.handoff_label}
                      </Text>
                      {canToggleDetail ? (
                        <SymbolIcon
                          name={isOpen ? 'chevron.up' : 'chevron.down'}
                          size={10}
                          color={colors.textDim}
                        />
                      ) : null}
                    </View>
                  ) : null}

                  {isOpen && st.detail ? (
                    <View
                      style={[
                        styles.detailBox,
                        {
                          backgroundColor: colors.surfaceSoft,
                          borderColor: colors.border,
                          borderRadius: radii.sm,
                        },
                      ]}>
                      <Text
                        selectable
                        style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
                        {st.detail}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chainStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  chainChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: StyleSheet.hairlineWidth,
  },
  timelineWrap: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  stageRow: {
    flexDirection: 'row',
    gap: 10,
  },
  railCol: {
    width: 20,
    alignItems: 'center',
  },
  nodeDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeNum: {
    fontSize: 10,
    fontWeight: '600',
  },
  railLine: {
    width: 1,
    flex: 1,
    marginTop: 3,
    minHeight: 14,
  },
  stageBody: {
    flex: 1,
    gap: 4,
  },
  stageTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  handoffPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 2,
  },
  detailBox: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 8,
    marginTop: 3,
  },
});
