import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  actOnL5Deliverable,
  ingestL5NoticeClip,
  type L5DeskSettings,
  type L5MorningBrief,
  type L5ReadyDeliverable,
  runL5MorningBuild,
  updateL5DeskSettings,
} from '@/api';
import { downloadFileToCacheWithRefresh } from '@/components/ChatFileCard';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  IconButton,
  Pill,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import type { GeneratedFileCardItem } from '@/utils/chatFileBlocks';

const CLIP_NOTICE_RE =
  /(?:提交|上交|报送|截稿|截止|汇总|质量分析|分析报告|教学计划|总结|教案|学案|试卷|公开课|表格|交表|明天前|周五前|下班前|今日前|今晚前)/u;
const CLIP_NOISE_RE = /(?:祝您|祝各位|早安|晚安|注意保暖|记得喝水)/u;

function formatEngineLabel(item: L5ReadyDeliverable): string {
  if (item.engine === 'xelatex' || item.file_kind === 'pdf') return 'XeLaTeX PDF';
  if (item.engine === 'docx_omml' || item.file_kind === 'word') return 'Word 原生公式';
  if (item.file_kind === 'excel') return 'Excel 公式表';
  return 'PPT 课件';
}

function toGeneratedFileItem(item: L5ReadyDeliverable): GeneratedFileCardItem {
  const mime =
    item.file_kind === 'pdf'
      ? 'application/pdf'
      : item.file_kind === 'excel'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : item.file_kind === 'ppt'
          ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  return {
    id: item.artifact_id || item.item_id,
    title: item.title,
    file_name: item.file_name,
    file_kind: item.file_kind,
    mime_type: mime,
    size_bytes: item.size_bytes,
    summary: item.workflow_summary,
    storage_path: item.storage_path,
    signed_url: item.download_url || '',
  };
}

export function L5MorningDeskSection({
  workspaceId,
  brief,
  settings,
  pendingSignalCount,
  loading,
  onRefresh,
  onOpenChatWithPrompt,
}: {
  workspaceId: string | null;
  brief: L5MorningBrief | null;
  settings: L5DeskSettings | null;
  pendingSignalCount: number;
  loading: boolean;
  onRefresh: () => Promise<void> | void;
  onOpenChatWithPrompt: (prompt: string) => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [clipCandidate, setClipCandidate] = useState<string | null>(null);
  const dismissedClipRef = useRef<string>('');
  const [clipSheetOpen, setClipSheetOpen] = useState(false);
  const [clipDraft, setClipDraft] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);

  const probeClipboardForNotice = useCallback(async () => {
    if (!workspaceId) return;
    try {
      const hasStr = await Clipboard.hasStringAsync();
      if (!hasStr) return;
      const raw = (await Clipboard.getStringAsync()).trim();
      if (raw.length < 12 || raw.length > 2400) return;
      if (raw === dismissedClipRef.current) return;
      if (CLIP_NOISE_RE.test(raw) && !CLIP_NOTICE_RE.test(raw)) return;
      if (!CLIP_NOTICE_RE.test(raw)) return;
      setClipCandidate(raw);
    } catch {
      // ignore clipboard permission decline quietly
    }
  }, [workspaceId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void probeClipboardForNotice();
    }, 350);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void probeClipboardForNotice();
      }
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [probeClipboardForNotice]);

  const handleIngestNotice = async (noticeText: string, fromBanner = false) => {
    if (!workspaceId || !noticeText.trim()) return;
    setBusyKey('clip');
    try {
      const res = await ingestL5NoticeClip(workspaceId, {
        noticeText: noticeText.trim(),
        sourceKind: 'dingtalk',
        autoProduce: true,
      });
      if (fromBanner) {
        dismissedClipRef.current = noticeText;
        setClipCandidate(null);
      } else {
        setClipDraft('');
        setClipSheetOpen(false);
      }
      if (res.accepted > 0) {
        triggerSuccessHaptic();
        showToast('已托管给小派，云端正在自动出成品（稍后下拉刷新即见）', 'success');
        await onRefresh();
      } else {
        showToast('未识别到具体截稿或文件需求，已自动过滤废话', 'info');
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '托管失败，请稍后重试', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunPreproduce = async () => {
    if (!workspaceId || busyKey) return;
    triggerLightHaptic();
    setBusyKey('build');
    try {
      const res = await runL5MorningBuild(workspaceId);
      triggerSuccessHaptic();
      if (res.produced_now > 0) {
        showToast(`已备好 ${res.produced_now} 份可下载成品文件`, 'success');
      } else {
        showToast('今日成品与硬重点日程已是最新', 'info');
      }
      await onRefresh();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '预产失败，请稍后重试', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadAndShare = async (item: L5ReadyDeliverable) => {
    if (!workspaceId) return;
    triggerLightHaptic();
    setBusyKey(`dl:${item.item_id}`);
    try {
      const { localUri } = await downloadFileToCacheWithRefresh(
        toGeneratedFileItem(item),
        workspaceId,
      );
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(localUri, {
          dialogTitle: `传到电脑 / 保存《${item.file_name}》`,
        });
      }
      void actOnL5Deliverable(workspaceId, {
        itemId: item.item_id,
        statusAction: 'downloaded',
        briefDate: brief?.brief_date,
      })
        .then(() => onRefresh())
        .catch(() => {});
      triggerSuccessHaptic();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '下载失败，请下拉刷新重试', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleOneSentenceTweak = async (item: L5ReadyDeliverable) => {
    if (!workspaceId) return;
    triggerLightHaptic();
    setBusyKey(`tw:${item.item_id}`);
    try {
      const res = await actOnL5Deliverable(workspaceId, {
        itemId: item.item_id,
        statusAction: 'tweaking',
        briefDate: brief?.brief_date,
      });
      onOpenChatWithPrompt(
        res.tweak_chat_prompt ||
          `请微调今日备好的《${item.file_name}》\n[原文件存储路径: ${item.storage_path}]\n请保留原版式，按我的要求修改：`,
      );
    } catch {
      onOpenChatWithPrompt(
        `请微调今日备好的《${item.file_name}》\n[原文件存储路径: ${item.storage_path}]`,
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleMarkDeliverable = async (
    item: L5ReadyDeliverable,
    statusAction: 'submitted' | 'skipped',
  ) => {
    if (!workspaceId) return;
    triggerLightHaptic();
    setBusyKey(`st:${item.item_id}`);
    try {
      await actOnL5Deliverable(workspaceId, {
        itemId: item.item_id,
        statusAction,
        briefDate: brief?.brief_date,
      });
      triggerSuccessHaptic();
      showToast(statusAction === 'submitted' ? '已标为已交' : '已从今日交付台移出', 'info');
      await onRefresh();
    } catch {
      showToast('更新失败，请重试', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveSettingsPatch = async (
    patch: Parameters<typeof updateL5DeskSettings>[1],
  ) => {
    if (!workspaceId) return;
    try {
      await updateL5DeskSettings(workspaceId, patch);
      triggerLightHaptic();
      await onRefresh();
    } catch {
      showToast('保存设置失败', 'error');
    }
  };

  const deliverables = (brief?.deliverables ?? []).filter((d) => d.status !== 'skipped');
  const timeline = brief?.timeline ?? [];
  const alerts = brief?.alerts ?? [];
  const sources = brief?.sources;

  return (
    <View style={{ gap: spacing.sm }}>
      {/* 1-Tap Clipboard DingTalk/Group Notice Banner */}
      {clipCandidate ? (
        <View
          style={[
            styles.clipBanner,
            {
              backgroundColor: colors.surface,
              borderColor: colors.accentBorder,
              borderRadius: radii.md,
            },
          ]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[typography.caption1, { color: colors.accent, fontWeight: '700' }]}>
              检测到钉钉/群截稿通知
            </Text>
            <Text numberOfLines={2} style={[typography.footnote, { color: colors.text }]}>
              {clipCandidate.replace(/\s+/g, ' ')}
            </Text>
          </View>
          <View style={styles.clipActions}>
            <Pressable
              accessibilityRole="button"
              disabled={busyKey === 'clip'}
              onPress={() => void handleIngestNotice(clipCandidate, true)}
              style={[
                styles.miniBtn,
                { backgroundColor: colors.accent, borderRadius: radii.sm },
              ]}>
              <Text style={[typography.caption1, { color: colors.accentContrast, fontWeight: '600' }]}>
                {busyKey === 'clip' ? '托管中…' : '自动出成品'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                dismissedClipRef.current = clipCandidate;
                setClipCandidate(null);
              }}
              style={styles.miniDismiss}>
              <SymbolIcon name="xmark" size={12} color={colors.textMuted} />
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Main L5 Morning Ready Desk Card (Symmetric Hairline Border — Zero Left Color Stripes!) */}
      <Card variant="elevated" padding="md">
        <View style={{ gap: spacing.sm }}>
          <View style={styles.topHeader}>
            <View style={{ flex: 1, gap: 3 }}>
              <View style={styles.kickerRow}>
                <Pill label="今日到岗交付台" tone="accent" />
                {pendingSignalCount > 0 ? (
                  <Pill label={`${pendingSignalCount} 条待预产`} tone="neutral" />
                ) : null}
              </View>
              <Text
                numberOfLines={2}
                style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
                {brief?.headline ||
                  (loading ? '正在汇总钉钉、课表、智学网与桌面目录…' : '今日硬重点与预产成品')}
              </Text>
            </View>
            <View style={styles.headerIcons}>
              <IconButton
                icon="doc.on.clipboard"
                accessibilityLabel="贴入钉钉通知托管"
                variant="ghost"
                size={30}
                onPress={() => {
                  triggerLightHaptic();
                  setClipSheetOpen(true);
                }}
              />
              <IconButton
                icon="slider.horizontal.3"
                accessibilityLabel="晨间交付设置"
                variant="ghost"
                size={30}
                onPress={() => {
                  triggerLightHaptic();
                  setSettingsOpen(true);
                }}
              />
            </View>
          </View>

          {/* 4-Source Live Strip (Pure Facts, Zero Fluff) */}
          <View style={styles.sourceRow}>
            {[
              {
                key: 'dt',
                label: `钉钉${sources?.dingtalk_signals ? ` ${sources.dingtalk_signals}` : ''}`,
                active: Boolean(sources?.dingtalk_signals || sources?.last_dingtalk_sync_at),
              },
              {
                key: 'tt',
                label: `课表 ${sources?.timetable_today_slots ?? 0}节`,
                active: (sources?.timetable_today_slots ?? 0) > 0,
              },
              {
                key: 'zx',
                label: `智学网${sources?.zhixue_weak_count ? ` ${sources.zhixue_weak_count}弱项` : ''}`,
                active: Boolean(sources?.zhixue_synced_at),
              },
              {
                key: 'fd',
                label: `桌面目录${sources?.desktop_folder_signals ? ` ${sources.desktop_folder_signals}` : ''}`,
                active: Boolean(sources?.desktop_folder_signals || sources?.last_desktop_sync_at),
              },
            ].map((src) => (
              <View
                key={src.key}
                style={[
                  styles.sourceChip,
                  {
                    backgroundColor: src.active ? colors.surfaceSoft : 'transparent',
                    borderColor: colors.border,
                    borderRadius: radii.pill,
                  },
                ]}>
                <View
                  style={[
                    styles.sourceDot,
                    { backgroundColor: src.active ? colors.success : colors.textDim },
                  ]}
                />
                <Text style={[typography.caption2, { color: src.active ? colors.text : colors.textDim }]}>
                  {src.label}
                </Text>
              </View>
            ))}
          </View>

          {/* Today Hard Timeline (Classes & Deadlines Only) */}
          {timeline.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.timelineRow}>
              {timeline.slice(0, 8).map((slot) => (
                <View
                  key={slot.id}
                  style={[
                    styles.timelineChip,
                    {
                      backgroundColor: colors.surfaceSoft,
                      borderColor: slot.kind === 'deadline' ? colors.accentBorder : colors.border,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      {
                        color: slot.kind === 'deadline' ? colors.accent : colors.textMuted,
                        fontWeight: '700',
                        fontVariant: ['tabular-nums'],
                      },
                    ]}>
                    {slot.time_label} · {slot.tag}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[typography.caption1, { color: colors.text, fontWeight: '600', maxWidth: 150 }]}>
                    {slot.title}
                  </Text>
                </View>
              ))}
            </ScrollView>
          ) : null}

          {/* Ready Real Files Stack — Side-by-Side C-Mode Actions */}
          {deliverables.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              {deliverables.map((item) => {
                const isDlBusy = busyKey === `dl:${item.item_id}`;
                const isTwBusy = busyKey === `tw:${item.item_id}`;
                const isDone = item.status === 'submitted';
                return (
                  <View
                    key={item.item_id}
                    style={[
                      styles.fileCard,
                      {
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                        opacity: isDone ? 0.68 : 1,
                      },
                    ]}>
                    <View style={styles.fileCardHead}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                        <Text
                          numberOfLines={1}
                          style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                          {item.source_badge} · {item.urgency_tag}
                        </Text>
                        <Text
                          style={[
                            typography.caption2,
                            {
                              color: colors.textMuted,
                              borderWidth: StyleSheet.hairlineWidth,
                              borderColor: colors.border,
                              borderRadius: 5,
                              paddingHorizontal: 5,
                              paddingVertical: 1,
                            },
                          ]}>
                          {formatEngineLabel(item)}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={isDone ? '归档该成品' : '标为已交'}
                          onPress={() =>
                            void handleMarkDeliverable(item, isDone ? 'skipped' : 'submitted')
                          }
                          style={styles.iconAction}>
                          <SymbolIcon
                            name={isDone ? 'checkmark.circle.fill' : 'checkmark.circle'}
                            size={16}
                            color={isDone ? colors.success : colors.textMuted}
                          />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="今日跳过"
                          onPress={() => void handleMarkDeliverable(item, 'skipped')}
                          style={styles.iconAction}>
                          <SymbolIcon name="xmark" size={13} color={colors.textDim} />
                        </Pressable>
                      </View>
                    </View>

                    <Text
                      numberOfLines={2}
                      style={[typography.body, { color: colors.text, fontWeight: '700' }]}>
                      {item.file_name}
                    </Text>
                    <Text numberOfLines={2} style={[typography.caption1, { color: colors.textMuted }]}>
                      {item.why_now}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption2, { color: colors.textDim }]}>
                      {item.workflow_summary}
                      {item.page_count ? ` · ${item.page_count} 页` : ''}
                      {item.status === 'downloaded' ? ' · 已发往本地' : ''}
                      {isDone ? ' · 已交' : ''}
                    </Text>

                    {/* C-Mode Side-by-Side Actions: Download/Send to Mac + 1-Sentence Tweak */}
                    <View style={styles.cActionRow}>
                      <Pressable
                        accessibilityRole="button"
                        disabled={isDlBusy}
                        onPress={() => void handleDownloadAndShare(item)}
                        style={[
                          styles.cBtn,
                          {
                            backgroundColor: colors.accent,
                            borderColor: colors.accent,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        {isDlBusy ? (
                          <ActivityIndicator size="small" color={colors.accentContrast} />
                        ) : (
                          <>
                            <SymbolIcon
                              name="square.and.arrow.up"
                              size={13}
                              color={colors.accentContrast}
                            />
                            <Text
                              style={[
                                typography.caption1,
                                { color: colors.accentContrast, fontWeight: '600' },
                              ]}>
                              下载 / 传电脑
                            </Text>
                          </>
                        )}
                      </Pressable>

                      <Pressable
                        accessibilityRole="button"
                        disabled={isTwBusy}
                        onPress={() => void handleOneSentenceTweak(item)}
                        style={[
                          styles.cBtn,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        <SymbolIcon name="wand.and.stars" size={13} color={colors.text} />
                        <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                          一句话微调
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : (
            <View
              style={[
                styles.emptyDeliverables,
                { borderColor: colors.border, borderRadius: radii.md },
              ]}>
              <Text style={[typography.caption1, { color: colors.textMuted, flex: 1 }]}>
                今日成品尚未生成。点右侧按钮立即按课表/智学网/钉钉预产真文件，或明早 {settings?.morning_push_time || '07:20'} 自动送达。
              </Text>
            </View>
          )}

          {/* High-Value Non-Duplicate Alerts (Max 3) */}
          {alerts.length > 0 ? (
            <View style={{ gap: 6 }}>
              {alerts.map((al) => (
                <Pressable
                  key={al.id}
                  accessibilityRole="button"
                  onPress={() => {
                    triggerLightHaptic();
                    onOpenChatWithPrompt(al.action_prompt);
                  }}
                  style={[
                    styles.alertRow,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radii.sm,
                    },
                  ]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      numberOfLines={1}
                      style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                      {al.source_badge} · {al.urgency_tag} · {al.title}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                      {al.fact}
                    </Text>
                  </View>
                  <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                    {al.action_label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {/* Bottom Bar: Preproduce Now + Paste DingTalk Notice */}
          <View style={styles.footerBar}>
            <Pressable
              accessibilityRole="button"
              disabled={busyKey === 'build'}
              onPress={() => void handleRunPreproduce()}
              style={[
                styles.footerBtn,
                { borderColor: colors.border, borderRadius: radii.sm },
              ]}>
              {busyKey === 'build' ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <SymbolIcon name="sparkles" size={13} color={colors.accent} />
              )}
              <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                {busyKey === 'build' ? '正在 4-Agent 预产…' : '立即预产今日文件'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerLightHaptic();
                setClipSheetOpen(true);
              }}
              style={[
                styles.footerBtn,
                { borderColor: colors.border, borderRadius: radii.sm },
              ]}>
              <SymbolIcon name="plus.circle" size={13} color={colors.textMuted} />
              <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                贴入钉钉通知
              </Text>
            </Pressable>
          </View>
        </View>
      </Card>

      {/* Paste DingTalk Notice Modal */}
      <Sheet
        visible={clipSheetOpen}
        onClose={() => setClipSheetOpen(false)}
        title="贴入钉钉 / 学校截稿通知">
        <View style={{ gap: spacing.md }}>
          <Text style={[typography.footnote, { color: colors.textMuted }]}>
            复制钉钉群里的交表、质量分析或听课通知粘贴到下方，小派自动提取截稿时间、过滤废话并在后台做好真文件。
          </Text>
          <TextInput
            multiline
            numberOfLines={4}
            value={clipDraft}
            onChangeText={setClipDraft}
            placeholder="例如：请各位数学老师明天 17:00 前提交七年级阶段质量分析表…"
            placeholderTextColor={colors.textDim}
            style={[
              styles.clipInput,
              {
                color: colors.text,
                backgroundColor: colors.surfaceSoft,
                borderColor: colors.border,
                borderRadius: radii.md,
              },
            ]}
          />
          <Button
            title={busyKey === 'clip' ? '正在托管与预产…' : '托管给小派并后台出成品'}
            variant="primary"
            fullWidth
            disabled={!clipDraft.trim() || busyKey === 'clip'}
            onPress={() => void handleIngestNotice(clipDraft, false)}
          />
        </View>
      </Sheet>

      {/* L5 Morning Desk Settings Modal */}
      <Sheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="晨间 L5 交付设置">
        <View style={{ gap: spacing.md }}>
          <View style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <Text style={[typography.body, { color: colors.text, fontWeight: '600' }]}>
                上班前自动预产真文件
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                每天 06:15 云端静默生成，到岗直接微调
              </Text>
            </View>
            <Switch
              value={settings?.enabled !== false}
              onValueChange={(v) => void handleSaveSettingsPatch({ enabled: v })}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              晨间硬重点推送时间（无成品/无截稿不打扰）
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {['07:00', '07:20', '07:45'].map((hm) => {
                const active = (settings?.morning_push_time || '07:20') === hm;
                return (
                  <Pressable
                    key={hm}
                    onPress={() => void handleSaveSettingsPatch({ morning_push_time: hm })}
                    style={[
                      styles.choicePill,
                      {
                        backgroundColor: active ? colors.accent : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: active ? colors.accentContrast : colors.text, fontWeight: '600' },
                      ]}>
                      {hm}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              每日自动预产上限（控成本防泛滥）
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[1, 2, 3].map((cnt) => {
                const active = (settings?.daily_max_files ?? 3) === cnt;
                return (
                  <Pressable
                    key={cnt}
                    onPress={() => void handleSaveSettingsPatch({ daily_max_files: cnt })}
                    style={[
                      styles.choicePill,
                      {
                        backgroundColor: active ? colors.accent : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption1,
                        { color: active ? colors.accentContrast : colors.text, fontWeight: '600' },
                      ]}>
                      最多 {cnt} 份
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: 8 }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              已接入的四大信号源
            </Text>
            {(
              [
                ['dingtalk', '钉钉待办 / 日程 / 通知'],
                ['timetable', '固定周课表'],
                ['zhixue', '智学网最新薄弱点'],
                ['desktop_folder', '电脑桌面监控文件夹'],
              ] as const
            ).map(([k, label]) => (
              <View key={k} style={styles.settingRow}>
                <Text style={[typography.footnote, { color: colors.text }]}>{label}</Text>
                <Switch
                  value={settings?.sources_enabled?.[k] !== false}
                  onValueChange={(v) =>
                    void handleSaveSettingsPatch({
                      sources_enabled: { [k]: v },
                    })
                  }
                />
              </View>
            ))}
          </View>
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  clipBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  clipActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  miniDismiss: {
    padding: 4,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  sourceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  sourceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sourceDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  timelineRow: {
    gap: 8,
    paddingVertical: 2,
  },
  timelineChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  fileCard: {
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 5,
  },
  fileCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  iconAction: {
    padding: 3,
  },
  cActionRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 6,
  },
  cBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyDeliverables: {
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  footerBar: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 2,
  },
  footerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  clipInput: {
    minHeight: 96,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    textAlignVertical: 'top',
    fontSize: 14,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  choicePill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
