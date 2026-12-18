// M98 (#1): Photo / Pasted Score Sheet Whole-Class Intake + Score Distribution & Lecture Outline
import { useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  commitScoreSheetApi,
  parseScoreSheetApi,
  type ScoreSheetParsedEntry,
  type ScoreSheetParseResponse,
} from '@/api';
import { triggerHeadlessJob } from '@/api/headlessJobs';
import { queryKeys } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';

interface ScoreSheetIntakeSheetProps {
  visible: boolean;
  onClose: () => void;
  defaultClassName?: string;
  onOpenChatWithPrompt: (prompt: string) => void;
}

const MAX_SCORE_PRESETS = [100, 120, 150, 50] as const;

export function ScoreSheetIntakeSheet({
  visible,
  onClose,
  defaultClassName,
  onOpenChatWithPrompt,
}: ScoreSheetIntakeSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const { workspaceId } = useSession();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('数学');
  const [maxScore, setMaxScore] = useState<number>(100);
  const [rawText, setRawText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [launchingLecture, setLaunchingLecture] = useState(false);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [committedCorrectionCount, setCommittedCorrectionCount] = useState<number | null>(null);
  const [parsed, setParsed] = useState<ScoreSheetParseResponse | null>(null);
  const [entries, setEntries] = useState<ScoreSheetParsedEntry[]>([]);
  const [committedStats, setCommittedStats] = useState<ScoreSheetParseResponse['stats'] | null>(null);

  const runParse = async (opts: { text?: string; imageBase64?: string; mimeType?: string }) => {
    if (!workspaceId || parsing) return;
    setParsing(true);
    setCommittedStats(null);
    try {
      const res = await parseScoreSheetApi(workspaceId, {
        text: opts.text,
        imageBase64: opts.imageBase64,
        mimeType: opts.mimeType,
        className: defaultClassName,
        title: title.trim() || undefined,
        subject: subject.trim() || '数学',
        maxScore,
      });
      setParsed(res);
      setEntries(res.entries);
      if (res.ocr_text && !rawText.trim()) {
        setRawText(res.ocr_text);
      }
      triggerSuccessHaptic();
      showToast(
        res.entries.length > 0
          ? `已识别 ${res.entries.length} 人成绩（未出表 ${res.missing_roster_students.length} 人）`
          : '未识别出有效「姓名+分数」行，请核对格式',
        res.entries.length > 0 ? 'success' : 'info',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '成绩单解析失败', 'error');
    } finally {
      setParsing(false);
    }
  };

  const handlePickPhoto = async (source: 'camera' | 'library') => {
    if (parsing || committing) return;
    try {
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast(source === 'camera' ? '请允许 EduPi 使用相机' : '请允许 EduPi 访问相册', 'warning');
        return;
      }
      const picked =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ base64: true, quality: 0.72 })
          : await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.72 });
      if (picked.canceled || !picked.assets?.[0]?.base64) return;
      const asset = picked.assets[0];
      await runParse({
        imageBase64: asset.base64 ?? undefined,
        mimeType: asset.mimeType || 'image/jpeg',
      });
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '读取成绩照片失败', 'error');
    }
  };

  const toggleEntry = (entryId: string) => {
    triggerSelectionHaptic();
    setCommittedStats(null);
    setEntries((prev) =>
      prev.map((e) => (e.entry_id === entryId ? { ...e, checked: !e.checked } : e)),
    );
  };

  const updateEntryScore = (entryId: string, valStr: string) => {
    const cleaned = valStr.replace(/[^\d.]/g, '');
    const num = cleaned ? Number(cleaned) : null;
    setCommittedStats(null);
    setEntries((prev) =>
      prev.map((e) => {
        if (e.entry_id !== entryId) return e;
        const valid = typeof num === 'number' && Number.isFinite(num);
        const nextPct = valid ? Math.max(0, Math.min(100, Math.round((num / maxScore) * 100))) : null;
        return {
          ...e,
          absent: false,
          score: valid ? num : null,
          score_pct: nextPct,
          delta_pct:
            nextPct !== null && typeof e.prev_avg_pct === 'number'
              ? nextPct - e.prev_avg_pct
              : null,
        };
      }),
    );
  };

  const selectedCount = entries.filter((e) => e.checked && e.student_id).length;

  const handleCommit = async () => {
    if (!workspaceId || !parsed || selectedCount === 0 || committing) return;
    setCommitting(true);
    try {
      const res = await commitScoreSheetApi(workspaceId, {
        title: title.trim() || parsed.title,
        subject: subject.trim() || parsed.subject,
        className: parsed.class_name,
        maxScore,
        observedOn: parsed.observed_on,
        entries,
      });
      setCommittedStats(res.stats);
      setCommittedCorrectionCount(res.correction_enrolled_count ?? null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['fused-student-graph', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['class-trends-preclass', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['correction-ledger', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['review-clusters', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaceStudentEvents(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(workspaceId) }),
      ]);
      triggerSuccessHaptic();
      const corrSuffix =
        (res.correction_enrolled_count ?? 0) > 0
          ? ` · ${res.correction_enrolled_count} 人已自动入待订正错题本`
          : '';
      showToast(
        `已写入 ${res.saved_profiles} 人成绩轨迹 · 同步 ${res.inserted_events} 条图谱事件${corrSuffix}`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '批量录分失败', 'error');
    } finally {
      setCommitting(false);
    }
  };

  const activeStats = committedStats ?? parsed?.stats ?? null;

  return (
    <Sheet visible={visible} onClose={onClose} title="整班成绩单拍照 / 粘贴一键录分">
      <ScrollView style={{ maxHeight: 580 }} contentContainerStyle={{ gap: spacing.sm, paddingBottom: 20 }}>
        <Text style={[typography.caption1, { color: colors.textMuted, lineHeight: 18 }]}>
          拍手写成绩单、听写登记表，或直接粘贴「姓名 分数」文本：自动对齐名册纠错并标记缺考，一键同步融合图谱与滑坡雷达，顺手出讲评提纲。
        </Text>

        {/* Exam Metadata */}
        <View style={styles.metaRow}>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="测验名称（如：一次函数第3练）"
            placeholderTextColor={colors.textMuted}
            style={[
              typography.footnote,
              styles.input,
              { flex: 2, color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
            ]}
          />
          <TextInput
            value={subject}
            onChangeText={setSubject}
            placeholder="学科"
            placeholderTextColor={colors.textMuted}
            style={[
              typography.footnote,
              styles.input,
              { flex: 1, color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceSoft, borderRadius: radii.sm },
            ]}
          />
        </View>

        <View style={styles.presetRow}>
          <Text style={[typography.caption2, { color: colors.textMuted }]}>满分：</Text>
          {MAX_SCORE_PRESETS.map((m) => {
            const on = maxScore === m;
            return (
              <Pressable
                key={m}
                onPress={() => {
                  triggerSelectionHaptic();
                  setMaxScore(m);
                }}
                style={[
                  styles.presetPill,
                  {
                    borderColor: on ? colors.accent : colors.border,
                    backgroundColor: on ? colors.accentSoft : colors.surface,
                  },
                ]}>
                <Text style={[typography.caption2, { color: on ? colors.accent : colors.textMuted, fontWeight: on ? '700' : '400' }]}>
                  {m}分
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Photo / Library buttons */}
        <View style={styles.metaRow}>
          <View style={{ flex: 1 }}>
            <Button
              title={parsing ? '识别中…' : '拍成绩单照片'}
              icon="camera.fill"
              size="sm"
              variant="secondary"
              disabled={parsing || committing}
              onPress={() => void handlePickPhoto('camera')}
              fullWidth
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="从相册选表"
              icon="photo.on.rectangle"
              size="sm"
              variant="secondary"
              disabled={parsing || committing}
              onPress={() => void handlePickPhoto('library')}
              fullWidth
            />
          </View>
        </View>

        {/* Paste / Edit text box */}
        <TextInput
          multiline
          value={rawText}
          onChangeText={setRawText}
          placeholder={'也可直接粘贴成绩行，例如：\n张明远 92\n李思涵 74 辅助线漏步骤\n王浩然 缺考'}
          placeholderTextColor={colors.textMuted}
          style={[
            typography.footnote,
            styles.textArea,
            { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceSoft, borderRadius: radii.md },
          ]}
        />

        <Button
          title={parsing ? '正在解析并对齐花名册…' : '解析成绩表并生成预览'}
          icon="sparkles"
          size="sm"
          loading={parsing}
          disabled={!rawText.trim() || parsing || committing}
          onPress={() => void runParse({ text: rawText })}
          fullWidth
        />

        {/* Stats & Distribution Preview */}
        {activeStats ? (
          <Card padding="md">
            <View style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
                  {parsed?.class_name || defaultClassName || '本班'} · 均分 {activeStats.avg_score ?? '-'} / {activeStats.max_score}
                </Text>
                <Pill label={`及格 ${activeStats.pass_rate_pct ?? 0}%`} tone="accent" />
              </View>
              <View style={styles.pillWrap}>
                <Pill label={`实考 ${activeStats.recorded_count} 人`} tone="neutral" />
                <Pill label={`优秀 ${activeStats.excellent_rate_pct ?? 0}%`} tone="success" />
                {activeStats.absent_count > 0 ? <Pill label={`缺考 ${activeStats.absent_count}`} tone="warning" /> : null}
                {parsed && parsed.missing_roster_students.length > 0 ? (
                  <Pill label={`未出表 ${parsed.missing_roster_students.length} 人`} tone="warning" />
                ) : null}
              </View>

              {/* Score buckets */}
              <View style={{ gap: 4 }}>
                {activeStats.buckets.map((b) => (
                  <View key={b.label} style={styles.bucketRow}>
                    <Text style={[typography.caption2, { color: colors.textMuted, width: 58 }]}>{b.label}</Text>
                    <View style={[styles.bucketTrack, { backgroundColor: colors.surfaceSoft }]}>
                      <View
                        style={[
                          styles.bucketFill,
                          {
                            width: `${Math.max(b.count > 0 ? 6 : 0, b.pct)}%`,
                            backgroundColor: b.label === '60%以下' ? colors.danger : colors.accent,
                          },
                        ]}
                      />
                    </View>
                    <Text style={[typography.caption2, { color: colors.text, width: 46, textAlign: 'right' }]}>
                      {b.count}人
                    </Text>
                  </View>
                ))}
              </View>

              {/* Lecture outline bullets */}
              {activeStats.lecture_outline.length > 0 ? (
                <View style={{ gap: 3, marginTop: 4 }}>
                  <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '700' }]}>
                    自动讲评要点：
                  </Text>
                  {activeStats.lecture_outline.map((line, idx) => (
                    <Text key={idx} style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                      • {line}
                    </Text>
                  ))}
                </View>
              ) : null}

              <Button
                title={launchingLecture ? '后台生成中…' : '一键生成讲评提纲与分层巩固卷'}
                icon="doc.richtext"
                size="sm"
                variant="secondary"
                loading={launchingLecture}
                disabled={launchingLecture}
                onPress={() => {
                  triggerLightHaptic();
                  if (!workspaceId) {
                    onClose();
                    onOpenChatWithPrompt(activeStats.lecture_prompt);
                    return;
                  }
                  setLaunchingLecture(true);
                  void triggerHeadlessJob({
                    workspaceId,
                    jobKind: 'lecture_plan',
                    title: `${defaultClassName || '本班'} ${title || '小测'} 讲评提纲与巩固卷`,
                    prompt: activeStats.lecture_prompt,
                    className: defaultClassName || undefined,
                    subject,
                  })
                    .then(() => {
                      triggerSuccessHaptic();
                      showToast('已在后台生成讲评提纲与巩固卷，做好后顶部横幅直接打开', 'success');
                      onClose();
                    })
                    .catch((err) => {
                      triggerErrorHaptic();
                      showToast(err instanceof Error ? err.message : '后台启动失败，请重试');
                    })
                    .finally(() => setLaunchingLecture(false));
                }}
                fullWidth
              />

              {/* M133: 3-Tier Layered Remediation Packets */}
              {(activeStats.tiered_packets?.length ?? 0) > 0 ? (
                <View style={{ gap: 6, marginTop: 4 }}>
                  <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '700' }]}>
                    按本次分档直出分层巩固单（零姓名泄漏）：
                  </Text>
                  {activeStats.tiered_packets!.map((tier) => {
                    const key = `tier:${tier.tier_id}`;
                    const busy = busyActionKey === key;
                    return (
                      <View
                        key={tier.tier_id}
                        style={[
                          styles.entryRow,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.separator,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={styles.pillWrap}>
                            <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                              {tier.label}
                            </Text>
                            <Pill label={`${tier.student_count} 人 · ${tier.score_band}`} tone="neutral" size="sm" />
                          </View>
                          <Text numberOfLines={2} style={[typography.caption2, { color: colors.textMuted }]}>
                            {tier.question_plan} · {tier.goal}
                          </Text>
                        </View>
                        <Pressable
                          disabled={!workspaceId || tier.student_count === 0 || busyActionKey !== null}
                          onPress={() => {
                            if (!workspaceId) return;
                            triggerLightHaptic();
                            setBusyActionKey(key);
                            void triggerHeadlessJob({
                              workspaceId,
                              jobKind: 'layered_homework',
                              title: `${defaultClassName || '本班'} ${title || '小测'} ${tier.label}巩固单`,
                              prompt: tier.headless_prompt,
                              className: defaultClassName || undefined,
                              subject,
                            })
                              .then(() => {
                                triggerSuccessHaptic();
                                showToast(`已提交后台生成「${tier.label}」巩固单`, 'success');
                              })
                              .catch((err) => {
                                triggerErrorHaptic();
                                showToast(err instanceof Error ? err.message : '提交分层巩固单失败', 'error');
                              })
                              .finally(() => setBusyActionKey(null));
                          }}
                          style={[
                            styles.presetPill,
                            {
                              backgroundColor:
                                tier.student_count > 0 ? colors.accentSoft : colors.surface,
                              borderColor:
                                tier.student_count > 0 ? colors.accent : colors.border,
                              opacity: tier.student_count > 0 ? 1 : 0.45,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption2,
                              {
                                color: tier.student_count > 0 ? colors.accent : colors.textDim,
                                fontWeight: '700',
                              },
                            ]}>
                            {busy ? '提交中…' : '直出本层'}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              ) : null}

              {/* M133: Flagged Low-Score / Sharp-Drop Personal Mistake Cards + Auto Correction Ledger Sync */}
              {(activeStats.remediation_cards?.length ?? 0) > 0 ? (
                <View style={{ gap: 6, marginTop: 4 }}>
                  <View style={styles.rowBetween}>
                    <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '700' }]}>
                      重点生个人巩固卡（低分/下滑自动入 7 天待订正本）
                    </Text>
                    {committedCorrectionCount !== null && committedCorrectionCount > 0 ? (
                      <Pill label={`已入订正本 ${committedCorrectionCount}人`} tone="success" size="sm" />
                    ) : null}
                  </View>
                  {activeStats.remediation_cards!.slice(0, 6).map((card) => {
                    const key = `card:${card.student_id || card.student_name}`;
                    const busy = busyActionKey === key;
                    return (
                      <View
                        key={key}
                        style={[
                          styles.entryRow,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.separator,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={styles.pillWrap}>
                            <Text style={[typography.caption1, { color: colors.text, fontWeight: '700' }]}>
                              {card.student_name}
                            </Text>
                            <Pill label={card.reason} tone="warning" size="sm" />
                          </View>
                          {card.note ? (
                            <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                              卷面备注：{card.note}
                            </Text>
                          ) : null}
                        </View>
                        <Pressable
                          disabled={!workspaceId || busyActionKey !== null}
                          onPress={() => {
                            if (!workspaceId) return;
                            triggerLightHaptic();
                            setBusyActionKey(key);
                            void triggerHeadlessJob({
                              workspaceId,
                              jobKind: 'variant_practice',
                              title: `${card.student_name} ${title || '小测'}个人错题巩固卡`,
                              prompt: card.card_prompt,
                              className: defaultClassName || undefined,
                              subject,
                              studentName: card.student_name,
                            })
                              .then(() => {
                                triggerSuccessHaptic();
                                showToast(`已为 ${card.student_name} 提交后台生成个人巩固卡`, 'success');
                              })
                              .catch((err) => {
                                triggerErrorHaptic();
                                showToast(err instanceof Error ? err.message : '提交巩固卡失败', 'error');
                              })
                              .finally(() => setBusyActionKey(null));
                          }}
                          style={[
                            styles.presetPill,
                            {
                              backgroundColor: colors.accentSoft,
                              borderColor: colors.accent,
                            },
                          ]}>
                          <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                            {busy ? '提交中…' : '直出巩固卡'}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          </Card>
        ) : null}

        {/* Per-student editable table */}
        {entries.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '700' }]}>
              逐人核对（已勾选 {selectedCount} / {entries.length}，分数可直接修改）
            </Text>
            {entries.map((entry) => (
              <View
                key={entry.entry_id}
                style={[
                  styles.entryRow,
                  {
                    backgroundColor: entry.checked ? colors.surface : colors.surfaceSoft,
                    borderColor: entry.match_kind === 'fuzzy' ? colors.warning : colors.separator,
                    borderRadius: radii.sm,
                    opacity: entry.checked ? 1 : 0.58,
                  },
                ]}>
                <Pressable onPress={() => toggleEntry(entry.entry_id)} hitSlop={6}>
                  <SymbolIcon
                    name={entry.checked ? 'checkmark.circle.fill' : 'circle'}
                    size={17}
                    color={entry.checked ? colors.accent : colors.textDim}
                  />
                </Pressable>
                <View style={{ flex: 1 }}>
                  <View style={styles.pillWrap}>
                    <Text style={[typography.footnote, { color: colors.text, fontWeight: '700' }]}>
                      {entry.student_name}
                    </Text>
                    {entry.match_kind === 'fuzzy' ? (
                      <Pill label={`纠错:${entry.raw_name}`} tone="warning" />
                    ) : entry.match_kind === 'unmatched' ? (
                      <Pill label="未在名册" tone="danger" />
                    ) : null}
                    {typeof entry.delta_pct === 'number' && Math.abs(entry.delta_pct) >= 8 ? (
                      <Pill
                        label={`${entry.delta_pct > 0 ? '+' : ''}${entry.delta_pct}%`}
                        tone={entry.delta_pct > 0 ? 'success' : 'danger'}
                      />
                    ) : null}
                  </View>
                  {entry.note ? (
                    <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                      {entry.note}
                    </Text>
                  ) : null}
                </View>
                {entry.absent ? (
                  <Pill label="缺考" tone="warning" />
                ) : (
                  <TextInput
                    keyboardType="decimal-pad"
                    value={entry.score === null ? '' : String(entry.score)}
                    onChangeText={(txt) => updateEntryScore(entry.entry_id, txt)}
                    style={[
                      typography.footnote,
                      styles.scoreBox,
                      { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceSoft },
                    ]}
                  />
                )}
              </View>
            ))}

            {parsed && parsed.missing_roster_students.length > 0 ? (
              <Card variant="soft" padding="sm">
                <Text style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                  名册中未出现在本表的 {parsed.missing_roster_students.length} 人：
                  {parsed.missing_roster_students.slice(0, 10).map((s) => s.name).join('、')}
                  {parsed.missing_roster_students.length > 10 ? '…' : ''}
                </Text>
              </Card>
            ) : null}

            <Button
              title={committing ? '正在写入全班图谱与趋势…' : `一键确认录分并同步图谱（${selectedCount}人）`}
              icon="checkmark.circle.fill"
              loading={committing}
              disabled={selectedCount === 0 || committing}
              onPress={() => void handleCommit()}
              fullWidth
            />
          </View>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  metaRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  presetPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  textArea: {
    minHeight: 88,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    textAlignVertical: 'top',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  bucketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bucketTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  bucketFill: {
    height: 8,
    borderRadius: 4,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
  },
  scoreBox: {
    width: 56,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 4,
    textAlign: 'center',
    fontWeight: '700',
  },
});
