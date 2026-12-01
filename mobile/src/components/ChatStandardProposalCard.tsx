// M58: Interactive Chat Confirmation Card for School / Group Classroom Evaluation Standard Proposals
// Parses ```edupi-standard-proposal ... ``` fenced blocks emitted when XiaoPai recognizes
// a teacher's school/group evaluation rubric (e.g. 心动课堂3.0) and converts it in 1 tap into:
//   1. An active Workspace Skill (for reviewing teaching designs & generating lesson plans)
//   2. An active Classroom Live analysis standard (for automatic post-class scoring)

import { useQueryClient } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  saveClassroomStandardSkill,
  type ClassroomStandardDimension,
  type ClassroomStandardProposal,
} from '@/api';
import { queryKeys, useClassroomStandardsQuery } from '@/state/queries';
import { useTheme } from '@/theme';
import {
  Pill,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

const PROPOSAL_BLOCK_RE = /```edupi-standard-proposal\s*\n([\s\S]*?)```/gu;

export function extractClassroomStandardProposalsFromMarkdown(content: string): {
  cleanMarkdown: string;
  proposals: ClassroomStandardProposal[];
} {
  if (!content || !content.includes('edupi-standard-proposal')) {
    return { cleanMarkdown: content, proposals: [] };
  }
  const proposals: ClassroomStandardProposal[] = [];
  const cleanMarkdown = content
    .replace(PROPOSAL_BLOCK_RE, (fullMatch, jsonBody: string) => {
      try {
        const parsed = JSON.parse(jsonBody.trim()) as Partial<ClassroomStandardProposal>;
        const standardName = String(parsed.standard_name || '').trim();
        const dims = Array.isArray(parsed.dimensions)
          ? parsed.dimensions
              .filter((d): d is ClassroomStandardDimension => Boolean(d && d.name && d.criteria))
              .slice(0, 12)
          : [];
        if (!standardName || dims.length === 0) return fullMatch;
        proposals.push({
          suggested_skill_id: String(parsed.suggested_skill_id || `std-${proposals.length + 1}`),
          standard_name: standardName,
          school_or_group: String(parsed.school_or_group || '').trim(),
          summary: String(parsed.summary || '').trim(),
          dimensions: dims,
          skill_markdown: typeof parsed.skill_markdown === 'string' ? parsed.skill_markdown : undefined,
        });
        return '';
      } catch {
        return fullMatch;
      }
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleanMarkdown, proposals };
}

function ChatStandardProposalCard({
  proposal,
  workspaceId,
}: {
  proposal: ClassroomStandardProposal;
  workspaceId: string | null;
}) {
  const { colors, radii, typography, isDark } = useTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const standardsQuery = useClassroomStandardsQuery(Boolean(workspaceId));
  const [savingMode, setSavingMode] = useState<'both' | 'chat_only' | null>(null);
  const [savedState, setSavedState] = useState<'both' | 'chat_only' | null>(null);
  const [expanded, setExpanded] = useState(false);

  const existingMatch = useMemo(() => {
    const list = standardsQuery.data ?? [];
    return (
      list.find(
        (s) => s.skill_id === proposal.suggested_skill_id || s.name === proposal.standard_name,
      ) ?? null
    );
  }, [proposal.standard_name, proposal.suggested_skill_id, standardsQuery.data]);

  const isSaved = Boolean(savedState || existingMatch);
  const classroomEnabled =
    savedState === 'both' || Boolean(existingMatch && existingMatch.apply_to_classroom);

  const handleSave = async (applyToClassroom: boolean) => {
    if (!workspaceId || savingMode) return;
    triggerLightHaptic();
    setSavingMode(applyToClassroom ? 'both' : 'chat_only');
    try {
      await saveClassroomStandardSkill(workspaceId, {
        skillId: proposal.suggested_skill_id,
        standardName: proposal.standard_name,
        schoolOrGroup: proposal.school_or_group,
        summary: proposal.summary,
        dimensions: proposal.dimensions,
        skillMarkdown: proposal.skill_markdown,
        enabled: true,
        applyToClassroom,
      });
      setSavedState(applyToClassroom ? 'both' : 'chat_only');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.classroomStandards(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
      ]);
      triggerSuccessHaptic();
      showToast(
        applyToClassroom
          ? `已保存「${proposal.standard_name}」为校本 Skill，并同步启用课堂实录分析`
          : `已保存「${proposal.standard_name}」为备课与评课 Skill`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存校本评价标准失败', 'error');
    } finally {
      setSavingMode(null);
    }
  };

  const visibleDims = expanded ? proposal.dimensions : proposal.dimensions.slice(0, 4);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: isSaved ? colors.success : colors.accentBorder,
          borderRadius: radii.lg,
        },
      ]}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View
          style={[
            styles.iconBox,
            {
              backgroundColor: isSaved
                ? isDark
                  ? '#143326'
                  : '#E8F8F0'
                : colors.accentSoft,
              borderRadius: radii.md,
            },
          ]}>
          <SymbolIcon
            name={isSaved ? 'checkmark.seal.fill' : 'sparkles'}
            size={16}
            color={isSaved ? colors.success : colors.accent}
          />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.titleRow}>
            <Text
              numberOfLines={1}
              style={[typography.subheadline, { color: colors.text, fontWeight: '700', flexShrink: 1 }]}>
              {proposal.standard_name}
            </Text>
            <Pill
              label={`${proposal.dimensions.length} 个维度`}
              tone={isSaved ? 'success' : 'accent'}
              size="sm"
            />
          </View>
          <Text numberOfLines={2} style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
            {proposal.school_or_group ? `${proposal.school_or_group} · ` : ''}
            {proposal.summary}
          </Text>
        </View>
      </View>

      {/* Extracted Dimensions Preview */}
      <View
        style={[
          styles.dimList,
          { backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
        ]}>
        {visibleDims.map((dim, idx) => (
          <View
            key={`${dim.name}-${idx}`}
            style={[
              styles.dimRow,
              idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
            ]}>
            <View style={styles.dimTitleRow}>
              <Text style={[typography.caption1, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                {idx + 1}. {dim.name}
              </Text>
              {dim.weight ? (
                <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                  {dim.weight}%
                </Text>
              ) : null}
            </View>
            <Text
              numberOfLines={expanded ? 4 : 2}
              style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
              {dim.criteria}
            </Text>
          </View>
        ))}
        {proposal.dimensions.length > 4 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setExpanded((v) => !v)}
            style={styles.expandBtn}>
            <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
              {expanded ? '收起维度列表' : `展开全部 ${proposal.dimensions.length} 个维度`}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Action Footer */}
      {isSaved ? (
        <View
          style={[
            styles.savedBar,
            {
              backgroundColor: isDark ? '#143326' : '#EBF9F1',
              borderRadius: radii.md,
            },
          ]}>
          <SymbolIcon name="checkmark.circle.fill" size={14} color={colors.success} />
          <Text style={[typography.caption1, { color: colors.success, fontWeight: '600', flex: 1 }]}>
            {classroomEnabled
              ? '已启用：审教案 / 生成教案 / 课堂实录分析将自动对照本标准'
              : '已保存为备课与审教案 Skill（可在「课堂实录 → 评价标准」随时接入实录分析）'}
          </Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            disabled={savingMode !== null}
            onPress={() => void handleSave(true)}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: colors.accent,
                borderRadius: radii.md,
                opacity: pressed || savingMode !== null ? 0.8 : 1,
              },
            ]}>
            {savingMode === 'both' ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <SymbolIcon name="wand.and.stars" size={14} color="#FFFFFF" />
            )}
            <Text style={[typography.footnote, { color: '#FFFFFF', fontWeight: '700' }]}>
              保存为校本 Skill 并启用课堂实录分析
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={savingMode !== null}
            onPress={() => void handleSave(false)}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
                opacity: pressed || savingMode !== null ? 0.75 : 1,
              },
            ]}>
            {savingMode === 'chat_only' ? (
              <ActivityIndicator size="small" color={colors.textMuted} />
            ) : null}
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              仅保存为教案生成与评审 Skill
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

export function ChatStandardProposalGroup({
  proposals,
  workspaceId,
}: {
  proposals: ClassroomStandardProposal[];
  workspaceId: string | null;
}) {
  if (!proposals.length) return null;
  return (
    <View style={{ gap: 10, marginTop: 8 }}>
      {proposals.map((p) => (
        <ChatStandardProposalCard
          key={p.suggested_skill_id + p.standard_name}
          proposal={p}
          workspaceId={workspaceId}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  iconBox: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dimList: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  dimRow: {
    paddingVertical: 6,
    gap: 2,
  },
  dimTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  expandBtn: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  savedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
});
