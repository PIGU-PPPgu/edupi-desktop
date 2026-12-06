import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  executeReflexAction,
  type IngestReflexResult,
  type ReflexParentDraft,
  type ReflexProposal,
  type ReflexProposalKind,
} from '@/api/classroomStudios';
import { useTheme } from '@/theme';
import {
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard } from '@/utils/copyTemplates';

interface ReflexSuggestionCardProps {
  workspaceId: string;
  reflex: IngestReflexResult;
  onDismiss: () => void;
  onActionExecuted?: (kind: ReflexProposalKind, summary: string) => void;
}

const TONE_LABELS: Record<ReflexParentDraft['tone'], string> = {
  gentle: '温和版',
  objective: '客观版',
  praise: '表扬版',
  group_notice: '群通知',
};

export function ReflexSuggestionCard({
  workspaceId,
  reflex,
  onDismiss,
  onActionExecuted,
}: ReflexSuggestionCardProps) {
  const { colors, radii, typography } = useTheme();
  const { showToast } = useToast();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [draftIdx, setDraftIdx] = useState(0);
  const [pointsOpen, setPointsOpen] = useState(false);

  if (reflex.level === 'quiet') return null;

  const drafts = Array.isArray(reflex.parent_drafts) ? reflex.parent_drafts : [];
  const talkingPoints = Array.isArray(reflex.talking_points) ? reflex.talking_points : [];
  const facts = Array.isArray(reflex.facts) ? reflex.facts.slice(0, 3) : [];
  const proposals = Array.isArray(reflex.proposals) ? reflex.proposals.slice(0, 3) : [];
  const activeDraft = drafts[Math.min(draftIdx, Math.max(0, drafts.length - 1))] ?? null;

  const isAction = reflex.level === 'action';

  const handleRunProposal = async (proposal: ReflexProposal) => {
    if (busyId || doneIds.includes(proposal.id)) return;
    setBusyId(proposal.id);
    try {
      const res = await executeReflexAction(workspaceId, {
        kind: proposal.kind,
        payload: proposal.payload,
        chainId: reflex.chain_id,
        proposalId: proposal.id,
      });
      setDoneIds((prev) => (prev.includes(proposal.id) ? prev : [...prev, proposal.id]));
      triggerSuccessHaptic();
      showToast(res.summary || '已执行', 'success');
      onActionExecuted?.(proposal.kind, res.summary);
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '执行失败，请稍后重试', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyDraft = async (draft: ReflexParentDraft) => {
    const ok = await copyTextToClipboard(draft.body);
    if (ok) {
      triggerSuccessHaptic();
      showToast('已复制草稿（仅复制，不会自动发送）', 'success');
    } else {
      triggerErrorHaptic();
      showToast('复制失败，请长按手动复制', 'warning');
    }
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: isAction ? colors.accent : colors.border,
          borderRadius: radii.md,
        },
      ]}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <SymbolIcon
            name={isAction ? 'sparkles' : 'lightbulb'}
            size={14}
            color={colors.accent}
            weight="semibold"
          />
          <Text
            style={[
              typography.caption2,
              styles.badge,
              {
                color: colors.accent,
                backgroundColor: colors.surfaceSoft,
                borderRadius: radii.xs,
              },
            ]}>
            {isAction ? '建议处理' : '顺手留意'}
          </Text>
          <Text
            numberOfLines={2}
            style={[typography.subheadline, styles.headline, { color: colors.text }]}>
            {reflex.headline}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="收起建议"
          hitSlop={10}
          onPress={() => {
            triggerLightHaptic();
            onDismiss();
          }}
          style={styles.closeBtn}>
          <SymbolIcon name="xmark" size={12} color={colors.textDim} weight="semibold" />
        </Pressable>
      </View>

      {reflex.summary ? (
        <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 19 }]}>
          {reflex.summary}
        </Text>
      ) : null}

      {facts.length > 0 ? (
        <View style={styles.chipWrap}>
          {facts.map((fact, idx) => (
            <View
              key={`${idx}-${fact}`}
              style={[
                styles.factChip,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.sm,
                },
              ]}>
              <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                {fact}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {proposals.length > 0 ? (
        <View style={styles.actionWrap}>
          {proposals.map((prop, idx) => {
            const done = doneIds.includes(prop.id);
            const busy = busyId === prop.id;
            const isPrimary = idx === 0 && isAction && !done;
            return (
              <Pressable
                key={prop.id}
                accessibilityRole="button"
                disabled={done || Boolean(busyId)}
                onPress={() => void handleRunProposal(prop)}
                style={[
                  styles.actionPill,
                  {
                    borderRadius: radii.sm,
                    backgroundColor: isPrimary ? colors.text : colors.surfaceSoft,
                    borderColor: isPrimary ? colors.text : colors.border,
                    opacity: done ? 0.65 : busyId && !busy ? 0.5 : 1,
                  },
                ]}>
                {busy ? (
                  <ActivityIndicator
                    size="small"
                    color={isPrimary ? colors.canvas : colors.textMuted}
                  />
                ) : done ? (
                  <SymbolIcon name="checkmark" size={11} color={colors.accent} weight="bold" />
                ) : null}
                <Text
                  style={[
                    typography.caption1,
                    {
                      color: isPrimary ? colors.canvas : colors.text,
                      fontWeight: '600',
                    },
                  ]}>
                  {done ? `已${prop.label.slice(0, 6)}` : prop.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {drafts.length > 0 || talkingPoints.length > 0 ? (
        <View style={[styles.togglesRow, { borderTopColor: colors.border }]}>
          {drafts.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerSelectionHaptic();
                setDraftsOpen((v) => !v);
              }}
              style={styles.toggleBtn}>
              <SymbolIcon
                name={draftsOpen ? 'chevron.up' : 'doc.on.doc'}
                size={12}
                color={colors.accent}
              />
              <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                家长草稿（{drafts.length} 版 · 仅复制）
              </Text>
            </Pressable>
          ) : null}
          {talkingPoints.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerSelectionHaptic();
                setPointsOpen((v) => !v);
              }}
              style={styles.toggleBtn}>
              <SymbolIcon
                name={pointsOpen ? 'chevron.up' : 'text.bubble'}
                size={12}
                color={colors.textDim}
              />
              <Text style={[typography.caption1, { color: colors.textDim }]}>谈话要点</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {draftsOpen && activeDraft ? (
        <View
          style={[
            styles.draftBox,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.sm,
            },
          ]}>
          {drafts.length > 1 ? (
            <View style={styles.toneRow}>
              {drafts.map((d, i) => {
                const selected = i === draftIdx;
                return (
                  <Pressable
                    key={`${d.tone}-${i}`}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setDraftIdx(i);
                    }}
                    style={[
                      styles.toneChip,
                      {
                        borderRadius: radii.xs,
                        backgroundColor: selected ? colors.text : colors.surface,
                        borderColor: selected ? colors.text : colors.border,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption2,
                        { color: selected ? colors.canvas : colors.textMuted, fontWeight: '600' },
                      ]}>
                      {TONE_LABELS[d.tone] || d.tone}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <Text selectable style={[typography.footnote, { color: colors.text, lineHeight: 20 }]}>
            {activeDraft.body}
          </Text>
          <View style={styles.draftFooter}>
            <Text style={[typography.caption2, { color: colors.textDim }]}>
              仅复制，不会自动发送
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleCopyDraft(activeDraft)}
              style={[
                styles.copyBtn,
                {
                  borderRadius: radii.xs,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}>
              <SymbolIcon name="doc.on.doc" size={11} color={colors.text} />
              <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                复制草稿
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {pointsOpen && talkingPoints.length > 0 ? (
        <View
          style={[
            styles.draftBox,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.sm,
            },
          ]}>
          {talkingPoints.slice(0, 2).map((pt, i) => (
            <Text
              key={`${i}-${pt}`}
              style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
              {`${i + 1}. ${pt}`}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontWeight: '600',
    overflow: 'hidden',
  },
  headline: {
    fontWeight: '600',
    flexShrink: 1,
  },
  closeBtn: {
    padding: 4,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  factChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: '100%',
  },
  actionWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 2,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  togglesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    gap: 12,
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  draftBox: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  toneRow: {
    flexDirection: 'row',
    gap: 6,
  },
  toneChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: StyleSheet.hairlineWidth,
  },
  draftFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
