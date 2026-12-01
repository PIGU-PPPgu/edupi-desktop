// M58-M59: Interactive Chat Confirmation Card for School / Group Classroom Evaluation Standard Proposals
// Parses ```edupi-standard-proposal ... ``` fenced blocks emitted when XiaoPai recognizes
// a teacher's school/group evaluation rubric and converts it in 1 tap into:
//   1. An active Workspace Skill (for reviewing teaching designs & generating lesson plans)
//   2. An active Classroom Live analysis standard (for automatic post-class per-sub-indicator scoring)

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

function buildDimensionsSignature(dims: ClassroomStandardDimension[] | undefined): string {
  if (!Array.isArray(dims)) return '';
  return JSON.stringify(
    dims.map((d) => ({
      n: String(d.name || '').trim(),
      w: typeof d.weight === 'number' && Number.isFinite(d.weight) && d.weight > 0 ? Math.round(d.weight) : null,
      c: String(d.criteria || '').trim(),
      i: Array.isArray(d.indicators) ? d.indicators.map((x) => String(x || '').trim()).filter(Boolean) : [],
      s: Array.isArray(d.sub_indicators)
        ? d.sub_indicators.map((sub) => `${sub.code || ''}:${sub.name}:${(sub.levels || []).length}`)
        : [],
    })),
  );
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
  const [optimisticSave, setOptimisticSave] = useState<{
    mode: 'both' | 'chat_only';
    queryStamp: number;
  } | null>(null);
  const [expanded, setExpanded] = useState(false);

  const existingMatch = useMemo(() => {
    const list = standardsQuery.data ?? [];
    const normPropName = proposal.standard_name.replace(/\s+/g, '').toLowerCase();
    return (
      list.find(
        (s) =>
          s.skill_id === proposal.suggested_skill_id ||
          s.name.replace(/\s+/g, '').toLowerCase() === normPropName,
      ) ?? null
    );
  }, [proposal.standard_name, proposal.suggested_skill_id, standardsQuery.data]);

  // Optimistic save automatically yields to live server state once standardsQuery refreshes
  const savedState: 'both' | 'chat_only' | null =
    optimisticSave && optimisticSave.queryStamp === standardsQuery.dataUpdatedAt
      ? optimisticSave.mode
      : null;

  const hasDimensionUpdate = useMemo(() => {
    if (!existingMatch || savedState !== null) return false;
    const existingDims = Array.isArray(existingMatch.rubric_json?.dimensions)
      ? existingMatch.rubric_json.dimensions
      : [];
    return buildDimensionsSignature(existingDims) !== buildDimensionsSignature(proposal.dimensions);
  }, [existingMatch, proposal.dimensions, savedState]);

  const effectiveEnabled =
    savedState !== null ? true : Boolean(existingMatch && existingMatch.enabled);
  const classroomEnabled =
    savedState === 'both' ||
    (savedState === null && Boolean(existingMatch && existingMatch.enabled && existingMatch.apply_to_classroom));
  const isFullyActive = Boolean((savedState === 'both' || (existingMatch && !hasDimensionUpdate && classroomEnabled)));
  const isSavedChatOnly =
    !hasDimensionUpdate &&
    ((savedState === 'chat_only') ||
      (savedState === null && Boolean(existingMatch && existingMatch.enabled && !existingMatch.apply_to_classroom)));
  const isDisabledExisting =
    !hasDimensionUpdate &&
    savedState === null &&
    Boolean(existingMatch && !existingMatch.enabled);

  const handleSave = async (applyToClassroom: boolean) => {
    if (!workspaceId || savingMode) return;
    triggerLightHaptic();
    setSavingMode(applyToClassroom ? 'both' : 'chat_only');
    try {
      await saveClassroomStandardSkill(workspaceId, {
        skillId: existingMatch?.skill_id || proposal.suggested_skill_id,
        standardName: proposal.standard_name,
        schoolOrGroup: proposal.school_or_group,
        summary: proposal.summary,
        dimensions: proposal.dimensions,
        skillMarkdown: proposal.skill_markdown,
        enabled: true,
        applyToClassroom,
      });
      setOptimisticSave({
        mode: applyToClassroom ? 'both' : 'chat_only',
        queryStamp: standardsQuery.dataUpdatedAt,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.classroomStandards(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.harness(workspaceId) }),
      ]);
      triggerSuccessHaptic();
      showToast(
        applyToClassroom
          ? `已${hasDimensionUpdate ? '覆盖更新' : '启用'}「${proposal.standard_name}」，同步用于教案与课堂实录分析`
          : `已${hasDimensionUpdate ? '更新' : '保存'}「${proposal.standard_name}」为备课与评课 Skill`,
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
          borderColor: isFullyActive ? colors.success : colors.accentBorder,
          borderRadius: radii.lg,
        },
      ]}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View
          style={[
            styles.iconBox,
            {
              backgroundColor: isFullyActive
                ? isDark
                  ? '#143326'
                  : '#E8F8F0'
                : colors.accentSoft,
              borderRadius: radii.md,
            },
          ]}>
          <SymbolIcon
            name={isFullyActive ? 'checkmark.seal.fill' : 'sparkles'}
            size={16}
            color={isFullyActive ? colors.success : colors.accent}
          />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.titleRow}>
            <Text
              numberOfLines={1}
              style={[typography.subheadline, { color: colors.text, fontWeight: '700', flexShrink: 1 }]}>
              {proposal.standard_name}
            </Text>
            {(() => {
              const subCnt = proposal.dimensions.reduce(
                (acc, item) => acc + (Array.isArray(item.sub_indicators) ? item.sub_indicators.length : 0),
                0,
              );
              return (
                <Pill
                  label={subCnt > 0 ? `${proposal.dimensions.length} 维度 · ${subCnt} 细项` : `${proposal.dimensions.length} 个维度`}
                  tone={isFullyActive ? 'success' : 'accent'}
                  size="sm"
                />
              );
            })()}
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
                  权重 {dim.weight}
                </Text>
              ) : null}
            </View>
            <Text
              numberOfLines={expanded ? 4 : 2}
              style={[typography.caption2, { color: colors.textMuted, lineHeight: 16 }]}>
              {dim.criteria}
            </Text>
            {Array.isArray(dim.sub_indicators) && dim.sub_indicators.length > 0 ? (
              <Text
                numberOfLines={expanded ? 6 : 2}
                style={[typography.caption2, { color: colors.textDim, lineHeight: 15, marginTop: 2 }]}>
                细项：{dim.sub_indicators.map((s) => `${s.code ? `${s.code} ` : ''}${s.name}`).join(' · ')}
              </Text>
            ) : null}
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
      {isFullyActive ? (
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
            已启用：审教案 / 生成教案 / 课堂实录分析将自动对照本标准
          </Text>
        </View>
      ) : hasDimensionUpdate ? (
        <View style={{ gap: 8 }}>
          <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
            本校已有同名标准，检测到新版维度或细则变化：
          </Text>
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
              <SymbolIcon name="arrow.triangle.2.circlepath" size={14} color="#FFFFFF" />
            )}
            <Text style={[typography.footnote, { color: '#FFFFFF', fontWeight: '700' }]}>
              覆盖更新为新版标准并启用实录分析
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
              仅覆盖更新备课与审教案 Skill
            </Text>
          </Pressable>
        </View>
      ) : isSavedChatOnly || isDisabledExisting ? (
        <View style={{ gap: 8 }}>
          <View
            style={[
              styles.savedBar,
              {
                backgroundColor: colors.surfaceSoft,
                borderRadius: radii.md,
              },
            ]}>
            <SymbolIcon
              name={effectiveEnabled ? 'checkmark.circle' : 'pause.circle'}
              size={14}
              color={colors.textMuted}
            />
            <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600', flex: 1 }]}>
              {isDisabledExisting
                ? '本标准当前处于停用状态'
                : '当前仅用于教案生成与评审，尚未接入课堂实录自动分析'}
            </Text>
          </View>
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
              启用并接入课堂实录分析
            </Text>
          </Pressable>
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
      {proposals.map((p, idx) => (
        <ChatStandardProposalCard
          key={`${p.suggested_skill_id}-${idx}`}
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
