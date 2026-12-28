// M149:
//   1. PraiseCardStudioSheet — 3-Second "Classroom Micro-Glow Praise Award Card" (zero scores/ranks)
//   2. EmergencyRescueSheet  — 10-Second Rescue Kit (sub-class 10-min quiz, 3-min speech teleprompter,
//      and Friday zero-ranking warm class WeChat weekly recap)

import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { MobileStudent } from '@/api';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  SegmentedControl,
  Sheet,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { exportHtmlPdfAndShare } from '@/utils/artifactExport';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import { getTodayIso } from '@/utils/date';
import {
  buildPraiseAwardCardHtml,
  buildPraiseWeChatCompanionText,
  buildZeroRankingWeeklyGroupRecap,
  HOMEROOM_SPEECH_PRESETS,
  PRAISE_PRESET_REASONS,
  PRAISE_THEMES,
  stripPrivateScoreAndRank,
  SUB_CLASS_QUIZ_ROUNDS,
  type PraiseCardThemeId,
} from '@/utils/praiseAndRescueLogic';

// ===========================================================================
// 1. 3-Second Classroom Micro-Glow Praise Card Studio
// ===========================================================================

export interface PraiseCardStudioSheetProps {
  visible: boolean;
  students: readonly MobileStudent[];
  className?: string | null;
  suggestedStudentName?: string | null;
  suggestedReason?: string | null;
  onClose: () => void;
}

export function PraiseCardStudioSheet({
  visible,
  students,
  className,
  suggestedStudentName,
  suggestedReason,
  onClose,
}: PraiseCardStudioSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [draftName, setDraftName] = useState<string | null>(null);
  const [draftHighlight, setDraftHighlight] = useState<string | null>(null);
  const [teacherSign, setTeacherSign] = useState('任课老师');
  const [themeId, setThemeId] = useState<PraiseCardThemeId>('warm_paper');
  const [exporting, setExporting] = useState(false);

  const studentName =
    draftName ?? (suggestedStudentName?.trim() || students[0]?.name || '');
  const highlightText =
    draftHighlight ?? (suggestedReason?.trim() || PRAISE_PRESET_REASONS[0]);

  const activeTheme = useMemo(
    () => PRAISE_THEMES.find((t) => t.id === themeId) ?? PRAISE_THEMES[0],
    [themeId],
  );

  const handleClose = () => {
    setDraftName(null);
    setDraftHighlight(null);
    onClose();
  };

  const handleExportAwardCard = async () => {
    if (!studentName.trim() || exporting) return;
    setExporting(true);
    triggerLightHaptic();
    try {
      const html = buildPraiseAwardCardHtml({
        studentName: studentName.trim(),
        className,
        highlightText,
        teacherSign,
        dateIso: getTodayIso(),
        theme: themeId,
      });
      await exportHtmlPdfAndShare({
        html,
        dialogTitle: `${studentName.trim()} · ${activeTheme.badgeText}`,
      });
      triggerSuccessHaptic();
      showToast('已生成精美的表扬奖状卡，可直接发家长或打印', 'success');
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '生成表扬卡失败', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleCopyWeChatText = async () => {
    const text = buildPraiseWeChatCompanionText({
      studentName: studentName.trim() || '孩子',
      className,
      highlightText,
    });
    const ok = await copyTextToClipboard(text);
    if (ok) {
      triggerSuccessHaptic();
      showToast('已复制表扬配文，发送奖状时顺手粘贴给家长', 'success');
    }
  };

  return (
    <Sheet visible={visible} onClose={handleClose} title="3 秒课堂微光表扬卡">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing.md, paddingBottom: 20 }}>
        <Text style={[typography.footnote, { color: colors.textMuted }]}>
          严守零分数排名隐私，只放孩子真实闪光瞬间。发给家长微信，孩子和家长都会开心一整周！
        </Text>

        {/* Live Editorial Preview Card */}
        <View
          style={[
            styles.previewFrame,
            {
              backgroundColor: activeTheme.bg,
              borderColor: activeTheme.border,
              borderRadius: radii.lg,
            },
          ]}>
          <View style={[styles.previewBadge, { backgroundColor: activeTheme.accent }]}>
            <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700', letterSpacing: 1 }}>
              ✦ {activeTheme.badgeText} ✦
            </Text>
          </View>
          <Text style={styles.previewName}>{studentName.trim() || '选择或输入姓名'} 同学</Text>
          <Text style={styles.previewCopy}>
            {stripPrivateScoreAndRank(highlightText) || PRAISE_PRESET_REASONS[0]}
          </Text>
          <View style={styles.rowBetween}>
            <Text style={{ fontSize: 11, color: '#6B7280' }}>
              {className ? `${className} · ` : ''}愿每一次进步都被温柔看见
            </Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: activeTheme.accent }}>
              {teacherSign.trim() || '任课老师'}
            </Text>
          </View>
        </View>

        {/* Theme Picker */}
        <View style={styles.rowGap}>
          {PRAISE_THEMES.map((t) => {
            const active = t.id === themeId;
            return (
              <Pressable
                key={t.id}
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  setThemeId(t.id);
                }}
                style={[
                  styles.themeChip,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: active ? colors.accent : colors.border,
                    borderRadius: radii.md,
                  },
                ]}>
                <View style={[styles.colorDot, { backgroundColor: t.accent }]} />
                <Text
                  style={[
                    typography.caption2,
                    { color: active ? colors.accent : colors.text, fontWeight: '600' },
                  ]}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Student Quick Picker */}
        <View style={{ gap: 6 }}>
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
            表扬学生
          </Text>
          <TextInput
            value={studentName}
            onChangeText={setDraftName}
            placeholder="输入学生姓名"
            placeholderTextColor={colors.textDim}
            style={[
              styles.singleInput,
              {
                color: colors.text,
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]}
          />
          {students.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {students.slice(0, 14).map((s) => {
                const active = studentName.trim() === s.name.trim();
                return (
                  <Pressable
                    key={s.student_id}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setDraftName(s.name);
                    }}
                    style={[
                      styles.pillChip,
                      {
                        backgroundColor: active ? colors.accent : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.border,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption2,
                        { color: active ? colors.accentContrast : colors.text, fontWeight: '500' },
                      ]}>
                      {s.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>

        {/* Bright Spot Copy + Presets */}
        <View style={{ gap: 6 }}>
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
            具体表扬闪光点（自动过滤敏感分数与排名）
          </Text>
          <TextInput
            value={highlightText}
            onChangeText={setDraftHighlight}
            multiline
            placeholder="写一句具体真心的表扬…"
            placeholderTextColor={colors.textDim}
            style={[
              styles.multiInput,
              {
                color: colors.text,
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]}
          />
          <View style={styles.wrapGap}>
            {PRAISE_PRESET_REASONS.map((r, idx) => (
              <Pressable
                key={`pr-${idx}`}
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  setDraftHighlight(r);
                }}
                style={[
                  styles.presetLine,
                  { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.sm },
                ]}>
                <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                  套用：{r}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
            落款签名
          </Text>
          <TextInput
            value={teacherSign}
            onChangeText={setTeacherSign}
            placeholder="如：王老师 / 数学王老师"
            placeholderTextColor={colors.textDim}
            style={[
              styles.singleInput,
              {
                color: colors.text,
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]}
          />
        </View>

        <View style={styles.rowGap}>
          <View style={{ flex: 1 }}>
            <Button
              title={exporting ? '正在生成奖状…' : '导出表扬卡发家长'}
              icon="square.and.arrow.up"
              variant="primary"
              loading={exporting}
              disabled={!studentName.trim() || exporting}
              fullWidth
              onPress={() => void handleExportAwardCard()}
            />
          </View>
          <Button
            title="复制微信配文"
            variant="secondary"
            onPress={() => void handleCopyWeChatText()}
          />
        </View>
      </ScrollView>
    </Sheet>
  );
}

// ===========================================================================
// 2. 10-Second Emergency Rescue Kit Sheet
// ===========================================================================

type RescueTab = 'subclass' | 'speech' | 'weekly';

export interface EmergencyRescueSheetProps {
  visible: boolean;
  className?: string | null;
  highlightNames?: readonly string[];
  classesCount?: number;
  onClose: () => void;
  onOpenPodiumRemote?: () => void;
}

export function EmergencyRescueSheet({
  visible,
  className,
  highlightNames = [],
  classesCount,
  onClose,
  onOpenPodiumRemote,
}: EmergencyRescueSheetProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();

  const [tab, setTab] = useState<RescueTab>('subclass');
  const [revealedRounds, setRevealedRounds] = useState<Record<number, boolean>>({});
  const [speechId, setSpeechId] = useState<string>(HOMEROOM_SPEECH_PRESETS[0].id);
  const [nextWeekTip, setNextWeekTip] = useState('');

  const activeSpeech = useMemo(
    () => HOMEROOM_SPEECH_PRESETS.find((s) => s.id === speechId) ?? HOMEROOM_SPEECH_PRESETS[0],
    [speechId],
  );

  const weeklyRecapText = useMemo(
    () =>
      buildZeroRankingWeeklyGroupRecap({
        className,
        highlightNames,
        classesCount,
        nextWeekTip: nextWeekTip.trim() || undefined,
      }),
    [className, classesCount, highlightNames, nextWeekTip],
  );

  return (
    <Sheet visible={visible} onClose={onClose} title="突发 10 秒救场百宝箱">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing.md, paddingBottom: 22 }}>
        <SegmentedControl<RescueTab>
          value={tab}
          onChange={(t) => {
            triggerSelectionHaptic();
            setTab(t);
          }}
          options={[
            { value: 'subclass', label: '代课抢答' },
            { value: 'speech', label: '班会提词' },
            { value: 'weekly', label: '群微光周报' },
          ]}
        />

        {tab === 'subclass' ? (
          <View style={{ gap: spacing.sm }}>
            <Text style={[typography.footnote, { color: colors.textMuted }]}>
              临时被叫去代课或自习镇场？直接照着这 3 轮 10 分钟零准备思维抢答带全班玩起来！
            </Text>
            {SUB_CLASS_QUIZ_ROUNDS.map((r) => {
              const revealed = Boolean(revealedRounds[r.round]);
              return (
                <Card key={r.round} variant="elevated" padding="md">
                  <View style={{ gap: 8 }}>
                    <View style={styles.rowBetween}>
                      <Pill label={r.durationLabel} tone="accent" size="sm" />
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          triggerSelectionHaptic();
                          setRevealedRounds((prev) => ({ ...prev, [r.round]: !revealed }));
                        }}>
                        <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
                          {revealed ? '隐藏答案' : '揭晓答案'}
                        </Text>
                      </Pressable>
                    </View>
                    <Text style={[typography.body, { color: colors.text, fontWeight: '600', lineHeight: 23 }]}>
                      {r.question}
                    </Text>
                    {revealed ? (
                      <View
                        style={[
                          styles.answerBox,
                          { backgroundColor: colors.accentSoft, borderRadius: radii.sm },
                        ]}>
                        <Text style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                          {r.punchlineAnswer}
                        </Text>
                      </View>
                    ) : null}
                    <Text style={[typography.caption2, { color: colors.textMuted }]}>
                      控场小招：{r.classroomTip}
                    </Text>
                  </View>
                </Card>
              );
            })}
            {onOpenPodiumRemote ? (
              <Button
                title="配讲台遥控器（大字翻牌点名 + 倒计时）"
                icon="rectangle.on.rectangle.angled"
                variant="primary"
                fullWidth
                onPress={() => {
                  onClose();
                  onOpenPodiumRemote();
                }}
              />
            ) : null}
          </View>
        ) : null}

        {tab === 'speech' ? (
          <View style={{ gap: spacing.sm }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {HOMEROOM_SPEECH_PRESETS.map((sp) => {
                const active = sp.id === speechId;
                return (
                  <Pressable
                    key={sp.id}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setSpeechId(sp.id);
                    }}
                    style={[
                      styles.pillChip,
                      {
                        backgroundColor: active ? colors.accent : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.border,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: active ? colors.accentContrast : colors.text, fontWeight: '600' },
                      ]}>
                      {sp.title}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Card variant="elevated" padding="lg">
              <View style={{ gap: 14 }}>
                <View style={styles.rowBetween}>
                  <Text style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
                    {activeSpeech.title}
                  </Text>
                  <Pill label={activeSpeech.duration} tone="neutral" size="sm" />
                </View>
                {activeSpeech.bullets.map((line, idx) => (
                  <Text
                    key={`sp-${idx}`}
                    style={[
                      typography.title3,
                      { color: colors.text, lineHeight: 28, fontWeight: '600' },
                    ]}>
                    {line}
                  </Text>
                ))}
                <Button
                  title="复制完整提词稿"
                  icon="doc.on.doc"
                  variant="secondary"
                  fullWidth
                  onPress={() => {
                    void copyTextToClipboard(
                      `${activeSpeech.title}\n\n${activeSpeech.bullets.join('\n')}`,
                    ).then(() => {
                      triggerSuccessHaptic();
                      showToast('已复制提词稿', 'success');
                    });
                  }}
                />
              </View>
            </Card>
          </View>
        ) : null}

        {tab === 'weekly' ? (
          <View style={{ gap: spacing.sm }}>
            <Text style={[typography.footnote, { color: colors.textMuted }]}>
              严守零成绩、零排名原则，只讲本周课堂微光与下周温馨提示，周五 3 秒搞定家长群周报。
            </Text>
            <TextInput
              value={nextWeekTip}
              onChangeText={setNextWeekTip}
              placeholder="可选：补充下周特别提醒（如：周一穿校服 / 带圆规三角板）"
              placeholderTextColor={colors.textDim}
              style={[
                styles.singleInput,
                {
                  color: colors.text,
                  backgroundColor: colors.surfaceSoft,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                },
              ]}
            />
            <Card variant="elevated" padding="md">
              <Text selectable style={[typography.footnote, { color: colors.text, lineHeight: 22 }]}>
                {weeklyRecapText}
              </Text>
            </Card>
            <Button
              title="一键复制发家长群"
              icon="doc.on.doc"
              variant="primary"
              fullWidth
              onPress={() => {
                void copyTextToClipboard(weeklyRecapText).then(() => {
                  triggerSuccessHaptic();
                  showToast('已复制零排名微光周报，切回微信直接粘贴', 'success');
                });
              }}
            />
          </View>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  previewFrame: {
    borderWidth: 2,
    padding: 16,
    gap: 10,
  },
  previewBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  previewName: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
  },
  previewCopy: {
    fontSize: 14,
    lineHeight: 22,
    color: '#1F2937',
    backgroundColor: 'rgba(255,255,255,0.75)',
    padding: 10,
    borderRadius: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  themeChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  colorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  singleInput: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  multiInput: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 74,
    textAlignVertical: 'top',
    fontSize: 14,
    lineHeight: 20,
  },
  pillChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  wrapGap: {
    gap: 6,
  },
  presetLine: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  answerBox: {
    padding: 10,
  },
});
