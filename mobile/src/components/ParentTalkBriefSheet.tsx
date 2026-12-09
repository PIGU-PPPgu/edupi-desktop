import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  fetchStudentParentTalkBriefApi,
  recordParentTalkLogApi,
} from '@/api';
import { useTheme } from '@/theme';
import {
  Button,
  Pill,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { exportArtifactPdfAndShare } from '@/utils/artifactExport';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import {
  enqueueOfflineOutbox,
  isLikelyNetworkErrorMessage,
  makeOutboxId,
} from '@/utils/offlineOutbox';
import { buildParentTalkBriefMarkdown } from '@/utils/parentTalkBriefMarkdown';

interface ParentTalkBriefSheetProps {
  visible: boolean;
  workspaceId: string | null;
  studentId?: string | null;
  studentName: string;
  className?: string | null;
  onClose: () => void;
  onLogged?: () => Promise<void> | void;
}

export function ParentTalkBriefSheet({
  visible,
  workspaceId,
  studentId,
  studentName,
  className,
  onClose,
  onLogged,
}: ParentTalkBriefSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [draftKind, setDraftKind] = useState<'invite' | 'summary'>('invite');
  const [summaryText, setSummaryText] = useState('');
  const [createFollowup, setCreateFollowup] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const briefQuery = useQuery({
    queryKey: [
      'student-parent-talk-brief',
      workspaceId,
      studentId || '',
      studentName,
      className || '',
    ],
    queryFn: () =>
      fetchStudentParentTalkBriefApi(workspaceId!, {
        studentId,
        studentName,
        className: className && className !== '未分班' ? className : null,
        windowDays: 30,
      }),
    enabled: Boolean(visible && workspaceId && (studentId || studentName)),
    staleTime: 20_000,
    retry: false,
  });

  const brief = briefQuery.data ?? null;
  const activeDraft =
    brief?.drafts.find((d) => d.kind === draftKind) ?? brief?.drafts[0] ?? null;

  const handleCopyDraft = async (text: string, label: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      triggerSuccessHaptic();
      showToast(`已复制${label}（仅复制，不会自动发送）`, 'success');
    } else {
      triggerErrorHaptic();
      showToast('复制失败，请稍后重试', 'warning');
    }
  };

  const handleExportPdf = async () => {
    if (!brief || exportingPdf) return;
    triggerLightHaptic();
    setExportingPdf(true);
    try {
      await exportArtifactPdfAndShare({
        title: `${brief.student_name} · 家长谈话速览`,
        subtitle: `${brief.class_name || '学生档案'} · 近 ${brief.window_days} 天`,
        markdown: buildParentTalkBriefMarkdown(brief),
      });
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '导出谈话速览 PDF 失败', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleSaveLog = async () => {
    const clean = summaryText.trim();
    if (!workspaceId || !clean || saving) return;
    triggerLightHaptic();
    setSaving(true);
    const resolvedClass =
      brief?.class_name || (className && className !== '未分班' ? className : null);
    const idemKey = makeOutboxId('pt');
    try {
      const res = await recordParentTalkLogApi(workspaceId, {
        studentId: brief?.student_id || studentId || null,
        studentName: brief?.student_name || studentName,
        className: resolvedClass,
        summary: clean,
        createFollowupTask: createFollowup,
        followupDays: 7,
        idempotencyKey: idemKey,
      });
      setSummaryText('');
      triggerSuccessHaptic();
      showToast(
        res.task_created
          ? `已记入家校沟通，并建 ${res.followup_due_date?.slice(5) || '7 天后'} 复查待办`
          : '已记入家校沟通档案',
        'success',
      );
      void briefQuery.refetch();
      await onLogged?.();
    } catch (err) {
      if (isLikelyNetworkErrorMessage(err)) {
        enqueueOfflineOutbox({
          id: `parent_talk:${idemKey}`,
          workspaceId,
          kind: 'parent_talk_log',
          label: `家校沟通 · ${brief?.student_name || studentName}`,
          payload: {
            studentId: brief?.student_id || studentId || null,
            studentName: brief?.student_name || studentName,
            className: resolvedClass,
            summary: clean,
            createFollowupTask: createFollowup,
            followupDays: 7,
            idempotencyKey: idemKey,
          },
        });
        setSummaryText('');
        triggerSuccessHaptic();
        showToast('网络不稳定，谈话记录已暂存本地，联网后自动补传', 'info');
      } else {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '保存谈话记录失败', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="家长谈话速览">
      <ScrollView
        style={{ maxHeight: 580 }}
        contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.md }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {briefQuery.isLoading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[typography.caption1, { color: colors.textMuted }]}>
              正在汇总近 30 天亮点与关注点…
            </Text>
          </View>
        ) : briefQuery.error ? (
          <View style={styles.centerBox}>
            <Text style={[typography.footnote, { color: colors.danger }]}>
              {briefQuery.error instanceof Error ? briefQuery.error.message : '加载速览失败'}
            </Text>
            <Button
              title="重试"
              size="sm"
              variant="secondary"
              onPress={() => void briefQuery.refetch()}
            />
          </View>
        ) : brief ? (
          <>
            {/* 10-Second Metrics Card */}
            <View
              style={[
                styles.box,
                {
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}>
              <View style={styles.rowBetween}>
                <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                  {brief.student_name}
                  {brief.class_name ? ` · ${brief.class_name}` : ''}
                </Text>
                <View style={styles.chipRow}>
                  <Pill label={`近 ${brief.window_days} 天`} tone="neutral" />
                  <Pressable
                    accessibilityRole="button"
                    disabled={exportingPdf}
                    hitSlop={6}
                    onPress={() => void handleExportPdf()}>
                    <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                      {exportingPdf ? '导出中…' : '导出 PDF'}
                    </Text>
                  </Pressable>
                </View>
              </View>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                {brief.headline}
              </Text>
              <View style={styles.metricsRow}>
                {[
                  { k: '闪光点', v: `${brief.strengths.length}` },
                  {
                    k: '关注/请假',
                    v: `${brief.metrics.concern_count + brief.metrics.leave_count}`,
                  },
                  {
                    k: '积分净值',
                    v:
                      brief.metrics.points_net > 0
                        ? `+${brief.metrics.points_net}`
                        : `${brief.metrics.points_net}`,
                  },
                  { k: '值日', v: `${brief.metrics.duty_count}次` },
                ].map((m) => (
                  <View key={m.k} style={styles.metricCell}>
                    <Text
                      style={[
                        typography.subheadline,
                        { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
                      ]}>
                      {m.v}
                    </Text>
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>{m.k}</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* 3-Step Affirm-First Outline */}
            <View style={{ gap: spacing.xs }}>
              <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '700' }]}>
                先扬后抑 · 三步谈话提纲
              </Text>
              {brief.outline.map((sec) => (
                <View
                  key={sec.step}
                  style={[
                    styles.box,
                    {
                      backgroundColor: colors.surface,
                      borderColor: sec.step === 1 ? colors.accentBorder : colors.border,
                      borderRadius: radii.sm,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.footnote,
                      {
                        color: sec.step === 1 ? colors.accent : colors.text,
                        fontWeight: '700',
                      },
                    ]}>
                    {sec.heading}
                  </Text>
                  {sec.bullets.map((b) => (
                    <Text key={b} style={[typography.caption1, { color: colors.text }]}>
                      · {b}
                    </Text>
                  ))}
                </View>
              ))}
            </View>

            {/* Copy-only Parent Message Drafts */}
            {activeDraft ? (
              <View style={{ gap: spacing.xs }}>
                <View style={styles.rowBetween}>
                  <View style={styles.chipRow}>
                    {(
                      [
                        { kind: 'invite', label: '谈前邀约' },
                        { kind: 'summary', label: '谈后总结' },
                      ] as const
                    ).map((opt) => {
                      const active = draftKind === opt.kind;
                      return (
                        <Pressable
                          key={opt.kind}
                          accessibilityRole="button"
                          onPress={() => {
                            triggerSelectionHaptic();
                            setDraftKind(opt.kind);
                          }}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? colors.accent : colors.surfaceSoft,
                              borderColor: active ? colors.accent : colors.border,
                              borderRadius: radii.pill,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption2,
                              {
                                color: active ? colors.accentContrast : colors.text,
                                fontWeight: '600',
                              },
                            ]}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={6}
                    onPress={() => void handleCopyDraft(activeDraft.body, activeDraft.title)}>
                    <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                      复制草稿
                    </Text>
                  </Pressable>
                </View>
                <View
                  style={[
                    styles.box,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: colors.border,
                      borderRadius: radii.sm,
                    },
                  ]}>
                  <Text style={[typography.caption1, { color: colors.text }]}>
                    {activeDraft.body}
                  </Text>
                </View>
              </View>
            ) : null}

            {/* Prior Parent Talks */}
            {brief.prior_talks.length > 0 ? (
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '700' }]}>
                  上次家校沟通（{brief.prior_talks.length}）
                </Text>
                <View
                  style={[
                    styles.box,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.sm,
                    },
                  ]}>
                  {brief.prior_talks.map((pt, idx) => (
                    <Text key={`${pt.date}-${idx}`} style={[typography.caption2, { color: colors.textMuted }]}>
                      {pt.date.slice(5)} · {pt.summary}
                    </Text>
                  ))}
                </View>
              </View>
            ) : null}
          </>
        ) : null}

        {/* Post-Talk 1-Sentence Logger (Available even when offline) */}
        <View
          style={[
            styles.box,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.md,
            },
          ]}>
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <SymbolIcon name="square.and.pencil" size={14} color={colors.accent} />
              <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                谈后记一句
              </Text>
            </View>
            <Text style={[typography.caption2, { color: colors.textDim }]}>弱网自动暂存</Text>
          </View>
          <TextInput
            multiline
            value={summaryText}
            onChangeText={setSummaryText}
            placeholder="记下家校共识，例如：家长同意每晚检查口算 10 分钟，一周后回访"
            placeholderTextColor={colors.textDim}
            style={[
              typography.footnote,
              styles.input,
              {
                color: colors.text,
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.sm,
              },
            ]}
          />
          <View style={styles.rowBetween}>
            <Text style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
              自动建 7 天后复查待办
              {brief?.suggested_followup_date ? `（${brief.suggested_followup_date.slice(5)}）` : ''}
            </Text>
            <Switch value={createFollowup} onValueChange={setCreateFollowup} />
          </View>
          <Button
            title={saving ? '正在保存…' : '保存谈话记录'}
            loading={saving}
            disabled={!summaryText.trim() || saving}
            onPress={() => void handleSaveLog()}
            fullWidth
            size="md"
          />
        </View>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
    gap: 8,
  },
  box: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  input: {
    minHeight: 72,
    textAlignVertical: 'top',
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
