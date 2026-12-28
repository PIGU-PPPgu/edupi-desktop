// M148: "Daily 1-Minute Personalized Teaching Sparks" Card Feed
// Swipe or tap through 3 fresh, 30-second cards grounded in the teacher's upcoming timetable
// & class stubborn mistake topics. 1-tap bookmark or inject straight into next lesson's warmup PDF!

import * as SecureStore from 'expo-secure-store';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { triggerHeadlessJob } from '@/api/headlessJobs';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  Pill,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { copyTextToClipboard } from '@/utils/copyTemplates';
import {
  buildDailySparkCards,
  type DailySparkCardItem,
} from '@/utils/dailySparkLogic';

const SAVED_SPARKS_KEY = 'edupi_saved_daily_sparks_v1';

export interface DailySparkFeedCardProps {
  workspaceId: string | null;
  todayIso: string;
  subject?: string | null;
  className?: string | null;
  lessonNotes?: string | null;
  stubbornTopics?: readonly { topic: string; subject?: string | null; teaching_tip?: string | null }[];
}

export function DailySparkFeedCard({
  workspaceId,
  todayIso,
  subject,
  className,
  lessonNotes,
  stubbornTopics,
}: DailySparkFeedCardProps) {
  const { colors, radii, typography } = useTheme();
  const { showToast } = useToast();

  const [activeIdx, setActiveIdx] = useState(0);
  const [rotationOffset, setRotationOffset] = useState(0);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [injectingId, setInjectingId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void SecureStore.getItemAsync(SAVED_SPARKS_KEY)
      .then((raw) => {
        if (!alive || !raw) return;
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setSavedIds(parsed.filter((x): x is string => typeof x === 'string').slice(-30));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const cards = useMemo(
    () =>
      buildDailySparkCards({
        todayIso,
        subject,
        className,
        lessonNotes,
        stubbornTopics,
        rotationOffset,
      }),
    [className, lessonNotes, rotationOffset, stubbornTopics, subject, todayIso],
  );

  const safeIdx = cards.length > 0 ? activeIdx % cards.length : 0;
  const activeCard: DailySparkCardItem | undefined = cards[safeIdx];
  if (!activeCard) return null;

  const isSaved = savedIds.includes(activeCard.id);
  const isInjecting = injectingId === activeCard.id;

  const handleToggleSave = () => {
    triggerSelectionHaptic();
    const next = isSaved
      ? savedIds.filter((id) => id !== activeCard.id)
      : [...savedIds.slice(-29), activeCard.id];
    setSavedIds(next);
    void SecureStore.setItemAsync(SAVED_SPARKS_KEY, JSON.stringify(next)).catch(() => {});
    showToast(isSaved ? '已取消收藏灵感' : '已收藏到我的灵感库', 'success');
  };

  const handleInjectWarmup = async () => {
    if (!workspaceId || isInjecting) return;
    setInjectingId(activeCard.id);
    triggerLightHaptic();
    try {
      const job = await triggerHeadlessJob({
        workspaceId,
        jobKind: 'warmup_pdf',
        title: activeCard.warmupJobTitle,
        prompt: activeCard.warmupJobPrompt,
        className: className || undefined,
        subject: subject || undefined,
        format: 'latex_pdf',
      });
      triggerSuccessHaptic();
      showToast(
        job.offlineQueued
          ? '当前弱网，已加入待发队列，联网后自动生成热身单'
          : '已塞进下节课热身！顶部横幅可实时预览或打印',
        job.offlineQueued ? 'info' : 'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '塞入热身卷失败', 'error');
    } finally {
      setInjectingId(null);
    }
  };

  return (
    <Card variant="surface" padding="md">
      <View style={{ gap: 10 }}>
        {/* Header with 3-tab indicator + refresh angle */}
        <View style={styles.rowBetween}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
            <SymbolIcon name="lightbulb.fill" size={14} color={colors.accent} />
            <Text style={[typography.subheadline, { color: colors.text, fontWeight: '700' }]}>
              今日 1 分钟备课灵感
            </Text>
            <Pill label={`${safeIdx + 1}/${cards.length}`} tone="accent" size="sm" />
          </View>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              triggerSelectionHaptic();
              setRotationOffset((v) => v + 1);
            }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              换一批
            </Text>
          </Pressable>
        </View>

        {/* Card switcher tabs */}
        <View style={styles.tabRow}>
          {cards.map((c, idx) => {
            const active = idx === safeIdx;
            return (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                onPress={() => {
                  triggerSelectionHaptic();
                  setActiveIdx(idx);
                }}
                style={[
                  styles.tabChip,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                    borderColor: active ? colors.accent : colors.border,
                    borderRadius: radii.pill,
                  },
                ]}>
                <Text
                  numberOfLines={1}
                  style={[
                    typography.caption2,
                    {
                      color: active ? colors.accent : colors.textMuted,
                      fontWeight: active ? '700' : '500',
                    },
                  ]}>
                  {c.kindLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Active Spark Body */}
        <View
          style={[
            styles.sparkBody,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.md,
            },
          ]}>
          <View style={styles.rowBetween}>
            <Text
              numberOfLines={2}
              style={[typography.subheadline, { color: colors.text, fontWeight: '700', flex: 1 }]}>
              {activeCard.title}
            </Text>
            <Text style={[typography.caption2, { color: colors.textDim }]}>
              {activeCard.readTimeLabel}
            </Text>
          </View>

          <Text style={[typography.footnote, { color: colors.textMuted, lineHeight: 20 }]}>
            {activeCard.body}
          </Text>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void copyTextToClipboard(activeCard.classroomLine).then(() => {
                triggerSuccessHaptic();
                showToast('已复制课堂开场金句', 'success');
              });
            }}
            style={[
              styles.quoteBox,
              { backgroundColor: colors.surface, borderLeftColor: colors.accent, borderRadius: radii.sm },
            ]}>
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              可直接说出口：{activeCard.classroomLine}
            </Text>
          </Pressable>
        </View>

        {/* Actions */}
        <View style={styles.actionRow}>
          <View style={{ flex: 1 }}>
            <Button
              title={isInjecting ? '正在生成热身单…' : '塞进下节课热身'}
              icon="sparkles"
              size="sm"
              variant="primary"
              loading={isInjecting}
              disabled={isInjecting || !workspaceId}
              fullWidth
              onPress={() => void handleInjectWarmup()}
            />
          </View>
          <Button
            title={isSaved ? '已收藏' : '收藏'}
            icon={isSaved ? 'bookmark.fill' : 'bookmark'}
            size="sm"
            variant="secondary"
            onPress={handleToggleSave}
          />
          <Button
            title="下一张"
            size="sm"
            variant="secondary"
            onPress={() => {
              triggerSelectionHaptic();
              setActiveIdx((i) => (i + 1) % cards.length);
            }}
          />
        </View>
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
  tabRow: {
    flexDirection: 'row',
    gap: 6,
  },
  tabChip: {
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  sparkBody: {
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  quoteBox: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderLeftWidth: 3,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
});
