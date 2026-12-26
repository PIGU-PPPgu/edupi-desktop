import * as Clipboard from 'expo-clipboard';
import * as SecureStore from 'expo-secure-store';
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
  actOnL5Alert,
  actOnL5Deliverable,
  actOnL5Signals,
  convertL5SignalToTask,
  ingestL5NoticeClip,
  type L5ActionKit,
  type L5DeskSettings,
  type L5MorningBrief,
  type L5PendingSignalItem,
  type L5ReadyDeliverable,
  type L5SourceKind,
  runL5MorningBuild,
  type SourceHealthSummary,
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
import { copyTextToClipboard } from '@/utils/copyTemplates';

const CLIP_NOTICE_RE =
  /(?:提交|上交|报送|截稿|截止|汇总|质量分析|分析报告|教学计划|总结|教案|学案|试卷|公开课|表格|交表|明天前|周五前|下班前|今日前|今晚前)/u;
const CLIP_NOISE_RE = /(?:祝您|祝各位|早安|晚安|注意保暖|记得喝水)/u;
const DISMISSED_CLIPS_STORAGE_KEY = 'edupi_l5_dismissed_clips_v1';
const ZHIXUE_REAUTH_DISMISSED_KEY = 'edupi_zhixue_reauth_dismissed_week_v1';
const MAX_DISMISSED_CLIPS = 24;

function hashClipNotice(raw: string): string {
  let h = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `clip_${(h >>> 0).toString(36)}_${raw.length}`;
}

function formatSourceKindLabel(kind: L5SourceKind): string {
  if (kind === 'dingtalk') return '钉钉';
  if (kind === 'feishu') return '飞书';
  if (kind === 'desktop_folder') return '电脑文件';
  if (kind === 'zhixue') return '智学网';
  if (kind === 'timetable') return '课表';
  return '通知';
}

function formatEngineLabel(item: L5ReadyDeliverable): string {
  if (item.engine === 'xelatex' || item.file_kind === 'pdf') return '印刷版 PDF';
  if (item.engine === 'docx_omml' || item.file_kind === 'word') return 'Word 文档';
  if (item.file_kind === 'excel') return 'Excel 表格';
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
  sourceHealth,
  pendingSignalCount,
  pendingSignals,
  loading,
  onRefresh,
  onOpenChatWithPrompt,
  onOpenZhixue,
}: {
  workspaceId: string | null;
  brief: L5MorningBrief | null;
  settings: L5DeskSettings | null;
  sourceHealth?: SourceHealthSummary | null;
  pendingSignalCount: number;
  pendingSignals?: L5PendingSignalItem[];
  loading: boolean;
  onRefresh: () => Promise<void> | void;
  onOpenChatWithPrompt: (prompt: string) => void;
  onOpenZhixue?: () => void;
}) {
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [dismissedZhixueWeek, setDismissedZhixueWeek] = useState<string | null>(null);
  const [dismissedFeishuBanner, setDismissedFeishuBanner] = useState(false);

  useEffect(() => {
    let cancelled = false;
    SecureStore.getItemAsync(ZHIXUE_REAUTH_DISMISSED_KEY)
      .then((val) => {
        if (!cancelled && val) setDismissedZhixueWeek(val);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);
  const [clipCandidate, setClipCandidate] = useState<string | null>(null);
  const dismissedClipHashesRef = useRef<string[]>([]);
  const clipsLoadedRef = useRef(false);
  const [clipSheetOpen, setClipSheetOpen] = useState(false);
  const [clipDraft, setClipDraft] = useState('');
  const [pendingSheetOpen, setPendingSheetOpen] = useState(false);
  const [pendingSourceFilter, setPendingSourceFilter] = useState<
    'all' | 'dingtalk' | 'feishu' | 'desktop_folder' | 'zhixue'
  >('all');
  const [expandedAlertId, setExpandedAlertId] = useState<string | null>(null);
  const [expandedSignalId, setExpandedSignalId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hiddenState, setHiddenState] = useState<{
    ws: string | null;
    deliverables: string[];
    alerts: string[];
    timeline: string[];
    signals: string[];
  }>({ ws: workspaceId, deliverables: [], alerts: [], timeline: [], signals: [] });

  const hiddenDeliverableIds = hiddenState.ws === workspaceId ? hiddenState.deliverables : [];
  const hiddenAlertIds = hiddenState.ws === workspaceId ? hiddenState.alerts : [];
  const hiddenTimelineIds = hiddenState.ws === workspaceId ? hiddenState.timeline : [];
  const hiddenSignalIds = hiddenState.ws === workspaceId ? hiddenState.signals : [];

  const updateHiddenIds = useCallback(
    (
      bucket: 'deliverables' | 'alerts' | 'timeline' | 'signals',
      updater: (prev: string[]) => string[],
    ) => {
      setHiddenState((prev) => {
        const base =
          prev.ws === workspaceId
            ? prev
            : { ws: workspaceId, deliverables: [], alerts: [], timeline: [], signals: [] };
        return { ...base, [bucket]: updater(base[bucket]) };
      });
    },
    [workspaceId],
  );

  const loadDismissedClipHashes = useCallback(async (): Promise<string[]> => {
    if (clipsLoadedRef.current) return dismissedClipHashesRef.current;
    try {
      const raw = await SecureStore.getItemAsync(DISMISSED_CLIPS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          dismissedClipHashesRef.current = parsed
            .filter((x): x is string => typeof x === 'string' && x.length > 0)
            .slice(-MAX_DISMISSED_CLIPS);
        }
      }
    } catch {
      // ignore storage read error
    } finally {
      clipsLoadedRef.current = true;
    }
    return dismissedClipHashesRef.current;
  }, []);

  const rememberDismissedClip = useCallback((text: string) => {
    const hash = hashClipNotice(text.trim());
    const next = [
      ...dismissedClipHashesRef.current.filter((h) => h !== hash),
      hash,
    ].slice(-MAX_DISMISSED_CLIPS);
    dismissedClipHashesRef.current = next;
    clipsLoadedRef.current = true;
    void SecureStore.setItemAsync(DISMISSED_CLIPS_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const probeClipboardForNotice = useCallback(async () => {
    if (!workspaceId) return;
    try {
      const hasStr = await Clipboard.hasStringAsync();
      if (!hasStr) return;
      const raw = (await Clipboard.getStringAsync()).trim();
      if (raw.length < 12 || raw.length > 2400) return;
      const dismissed = await loadDismissedClipHashes();
      if (dismissed.includes(hashClipNotice(raw))) return;
      if (CLIP_NOISE_RE.test(raw) && !CLIP_NOTICE_RE.test(raw)) return;
      if (!CLIP_NOTICE_RE.test(raw)) return;
      setClipCandidate(raw);
    } catch {
      // ignore clipboard permission decline quietly
    }
  }, [loadDismissedClipHashes, workspaceId]);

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
        rememberDismissedClip(noticeText);
        setClipCandidate(null);
      } else {
        setClipDraft('');
        setClipSheetOpen(false);
      }
      if (res.accepted > 0) {
        triggerSuccessHaptic();
        showToast('已添加', 'success');
        await onRefresh();
      } else {
        showToast('未识别到截止时间或文件要求', 'info');
      }
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '保存失败，请稍后重试', 'error');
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
        showToast(`已生成 ${res.produced_now} 份文件`, 'success');
      } else {
        showToast('已是最新', 'info');
      }
      await onRefresh();
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '准备文件失败，请稍后重试', 'error');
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
    updateHiddenIds('deliverables', (prev) =>
      prev.includes(item.item_id) ? prev : [...prev, item.item_id],
    );
    try {
      await actOnL5Deliverable(workspaceId, {
        itemId: item.item_id,
        statusAction,
        briefDate: brief?.brief_date,
      });
      triggerSuccessHaptic();
      showToast(statusAction === 'submitted' ? '已标为已交' : '已移出今日列表', 'info');
      await onRefresh();
    } catch {
      updateHiddenIds('deliverables', (prev) => prev.filter((id) => id !== item.item_id));
      triggerErrorHaptic();
      showToast('更新失败，请重试', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDismissAlert = async (
    targetKind: 'alert' | 'timeline',
    targetId: string,
    signalId?: string | null,
  ) => {
    if (!workspaceId) return;
    triggerLightHaptic();
    const key = `${targetKind}:${targetId}`;
    const bucket = targetKind === 'alert' ? 'alerts' : 'timeline';
    setBusyKey(key);
    updateHiddenIds(bucket, (prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
    try {
      const res = await actOnL5Alert(workspaceId, {
        targetKind,
        targetId,
        signalId,
        statusAction: 'done',
        briefDate: brief?.brief_date,
      });
      const resolvedSigId = res.resolved_signal_id || signalId;
      if (resolvedSigId) {
        updateHiddenIds('signals', (prev) =>
          prev.includes(resolvedSigId) ? prev : [...prev, resolvedSigId],
        );
      }
      triggerSuccessHaptic();
      showToast('已标记处理完成', 'info');
      await onRefresh();
    } catch {
      updateHiddenIds(bucket, (prev) => prev.filter((id) => id !== targetId));
      triggerErrorHaptic();
      showToast('更新失败，请重试', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDismissSignal = async (signalId: string) => {
    if (!workspaceId) return;
    triggerLightHaptic();
    setBusyKey(`sig:${signalId}`);
    updateHiddenIds('signals', (prev) => (prev.includes(signalId) ? prev : [...prev, signalId]));
    try {
      await actOnL5Signals(workspaceId, {
        signalIds: [signalId],
        statusAction: 'done',
        briefDate: brief?.brief_date,
      });
      triggerSuccessHaptic();
      showToast('已标为已处理', 'info');
      await onRefresh();
    } catch {
      updateHiddenIds('signals', (prev) => prev.filter((id) => id !== signalId));
      triggerErrorHaptic();
      showToast('更新失败，请重试', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCopyKitDraft = async (draft: string) => {
    const ok = await copyTextToClipboard(draft);
    if (ok) {
      triggerSuccessHaptic();
      showToast('已复制草稿（仅复制，不会自动发送）', 'success');
    } else {
      triggerErrorHaptic();
      showToast('复制失败，请手动复制', 'warning');
    }
  };

  const handleConvertKitToTask = async (params: {
    alertId?: string;
    signalId?: string | null;
    fallbackTitle: string;
    fallbackNote?: string;
    kit?: L5ActionKit;
    markDone: boolean;
  }) => {
    if (!workspaceId) return;
    const key = `task:${params.alertId || params.signalId || params.fallbackTitle}`;
    if (busyKey === key) return;
    triggerLightHaptic();
    setBusyKey(key);
    if (params.markDone) {
      if (params.alertId) {
        updateHiddenIds('alerts', (prev) =>
          prev.includes(params.alertId!) ? prev : [...prev, params.alertId!],
        );
      }
      if (params.signalId) {
        updateHiddenIds('signals', (prev) =>
          prev.includes(params.signalId!) ? prev : [...prev, params.signalId!],
        );
      }
    }
    try {
      const res = await convertL5SignalToTask(workspaceId, {
        alertId: params.alertId,
        signalId: params.signalId,
        title: params.kit?.task_preset.title || params.fallbackTitle,
        dueDate: params.kit?.task_preset.due_date,
        note: params.kit?.task_preset.note || params.fallbackNote,
        markDone: params.markDone,
        briefDate: brief?.brief_date,
      });
      triggerSuccessHaptic();
      showToast(
        res.deduped
          ? '该提醒已在待办中'
          : params.markDone
            ? '已转入待办并标为已处理'
            : '已转入待办',
        'success',
      );
      await onRefresh();
    } catch {
      if (params.markDone) {
        if (params.alertId) {
          updateHiddenIds('alerts', (prev) => prev.filter((id) => id !== params.alertId));
        }
        if (params.signalId) {
          updateHiddenIds('signals', (prev) => prev.filter((id) => id !== params.signalId));
        }
      }
      triggerErrorHaptic();
      showToast('转待办失败，请重试', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleClearAllSignals = async () => {
    if (!workspaceId || busyKey === 'sig:all') return;
    const idsToHide = visiblePendingSignals.map((s) => s.signal_id);
    if (idsToHide.length === 0) return;
    triggerLightHaptic();
    setBusyKey('sig:all');
    updateHiddenIds('signals', (prev) => Array.from(new Set([...prev, ...idsToHide])));
    try {
      await actOnL5Signals(workspaceId, {
        clearAllPending: true,
        statusAction: 'done',
        briefDate: brief?.brief_date,
      });
      triggerSuccessHaptic();
      showToast('已全部标为已处理', 'info');
      setPendingSheetOpen(false);
      await onRefresh();
    } catch {
      updateHiddenIds('signals', (prev) => prev.filter((id) => !idsToHide.includes(id)));
      triggerErrorHaptic();
      showToast('批量处理失败，请重试', 'error');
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

  const deliverables = (brief?.deliverables ?? []).filter(
    (d) =>
      d.status !== 'skipped' &&
      d.status !== 'submitted' &&
      !hiddenDeliverableIds.includes(d.item_id),
  );
  const timeline = (brief?.timeline ?? []).filter((slot) => !hiddenTimelineIds.includes(slot.id));
  const alerts = (brief?.alerts ?? []).filter(
    (a) => a.status !== 'done' && a.status !== 'dismissed' && !hiddenAlertIds.includes(a.id),
  );
  const visiblePendingSignals = (pendingSignals ?? []).filter(
    (s) => s.status === 'pending' && !hiddenSignalIds.includes(s.signal_id),
  );
  const visiblePendingCount = pendingSignals
    ? visiblePendingSignals.length
    : Math.max(0, pendingSignalCount - hiddenSignalIds.length);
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
              检测到一条群通知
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
                {busyKey === 'clip' ? '添加中…' : '添加'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                rememberDismissedClip(clipCandidate);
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
                <Pill label="今日安排" tone="accent" />
                {visiblePendingCount > 0 ? (
                  visiblePendingSignals.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="查看待处理提醒"
                      hitSlop={6}
                      onPress={() => {
                        triggerLightHaptic();
                        setPendingSheetOpen(true);
                      }}>
                      <Pill label={`${visiblePendingCount} 项待准备`} tone="neutral" />
                    </Pressable>
                  ) : (
                    <Pill label={`${visiblePendingCount} 项待准备`} tone="neutral" />
                  )
                ) : null}
              </View>
              <Text
                numberOfLines={2}
                style={[typography.headline, { color: colors.text, fontWeight: '700' }]}>
                {brief?.headline || (loading ? '加载中…' : '今日无待交')}
              </Text>
            </View>
            <View style={styles.headerIcons}>
              <IconButton
                icon="doc.on.clipboard"
                accessibilityLabel="贴入钉钉通知"
                variant="ghost"
                size={30}
                onPress={() => {
                  triggerLightHaptic();
                  setClipSheetOpen(true);
                }}
              />
              <IconButton
                icon="slider.horizontal.3"
                accessibilityLabel="早间提醒设置"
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
                  <View style={styles.timelineHead}>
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
                    {slot.kind === 'deadline' ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`标记${slot.title}已处理`}
                        hitSlop={6}
                        disabled={busyKey === `timeline:${slot.id}`}
                        onPress={() => void handleDismissAlert('timeline', slot.id)}
                        style={styles.timelineDismiss}>
                        <SymbolIcon name="xmark" size={11} color={colors.textDim} />
                      </Pressable>
                    ) : null}
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[typography.caption1, { color: colors.text, fontWeight: '600', maxWidth: 150 }]}>
                    {slot.title}
                  </Text>
                </View>
              ))}
            </ScrollView>
          ) : null}

          {/* M84-A: Self-Healing Zhixue Re-Auth Strip (weekly dedupe, dismissible) */}
          {sourceHealth?.zhixue_needs_reauth &&
          dismissedZhixueWeek !== sourceHealth.weekly_dedupe_ref &&
          onOpenZhixue ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                borderRadius: radii.sm,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.warning,
                backgroundColor: colors.surfaceSoft,
              }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  智学网登录已过期
                </Text>
                <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                  扫码一次即可恢复云端与学情同步
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  triggerLightHaptic();
                  onOpenZhixue();
                }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: radii.pill,
                  backgroundColor: colors.accent,
                }}>
                <Text
                  style={[
                    typography.caption1,
                    { color: colors.accentContrast, fontWeight: '600' },
                  ]}>
                  去扫码续期
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="本周不再提醒"
                hitSlop={6}
                onPress={() => {
                  triggerLightHaptic();
                  const wk = sourceHealth.weekly_dedupe_ref;
                  setDismissedZhixueWeek(wk);
                  void SecureStore.setItemAsync(ZHIXUE_REAUTH_DISMISSED_KEY, wk).catch(() => {});
                  const reauthSigs = (pendingSignals || [])
                    .filter(
                      (s) =>
                        s.source_kind === 'zhixue' &&
                        (s.title.includes('登录已过期') || s.title.includes('扫码续期')),
                    )
                    .map((s) => s.signal_id);
                  if (workspaceId && reauthSigs.length > 0) {
                    void actOnL5Signals(workspaceId, {
                      signalIds: reauthSigs,
                      statusAction: 'dismissed',
                      briefDate: brief?.brief_date,
                    }).catch(() => {});
                  }
                }}
                style={styles.iconAction}>
                <SymbolIcon name="xmark" size={12} color={colors.textDim} />
              </Pressable>
            </View>
          ) : null}

          {/* M142: Desktop Phase 16 Feishu read-only perception auth expiry banner */}
          {!dismissedFeishuBanner &&
          sourceHealth?.items.some((item) => item.id === 'feishu' && item.status === 'needs_reauth') ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                borderRadius: radii.sm,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.warning,
                backgroundColor: colors.surfaceSoft,
              }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                  飞书同步授权已过期
                </Text>
                <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                  请在电脑端「感知与连接」重新授权飞书（仅只读同步）
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="暂不提醒飞书重新授权"
                hitSlop={6}
                onPress={() => {
                  triggerLightHaptic();
                  setDismissedFeishuBanner(true);
                }}
                style={styles.iconAction}>
                <SymbolIcon name="xmark" size={12} color={colors.textDim} />
              </Pressable>
            </View>
          ) : null}

          {/* Ready Real Files Stack — Side-by-Side C-Mode Actions */}
          {deliverables.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              {deliverables.map((item) => {
                const isDlBusy = busyKey === `dl:${item.item_id}`;
                const isTwBusy = busyKey === `tw:${item.item_id}`;
                return (
                  <View
                    key={item.item_id}
                    style={[
                      styles.fileCard,
                      {
                        backgroundColor: colors.surfaceSoft,
                        borderColor: colors.border,
                        borderRadius: radii.md,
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
                          accessibilityLabel="标为已交"
                          hitSlop={6}
                          onPress={() => void handleMarkDeliverable(item, 'submitted')}
                          style={styles.iconAction}>
                          <SymbolIcon name="checkmark.circle" size={16} color={colors.textMuted} />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="今日跳过"
                          hitSlop={6}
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
                          修改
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
                暂无待交文件
              </Text>
            </View>
          )}

          {/* High-Value Non-Duplicate Alerts (Max 3) */}
          {alerts.length > 0 ? (
            <View style={{ gap: 6 }}>
              {alerts.map((al) => {
                const kit = al.action_kit;
                const expanded = expandedAlertId === al.id;
                const taskBusy = busyKey === `task:${al.id}`;
                return (
                  <View
                    key={al.id}
                    style={[
                      styles.alertWrap,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderRadius: radii.sm,
                      },
                    ]}>
                    <View style={styles.alertTopRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          if (
                            onOpenZhixue &&
                            al.source_kind === 'zhixue' &&
                            (al.title.includes('登录已过期') || al.title.includes('扫码续期'))
                          ) {
                            onOpenZhixue();
                            return;
                          }
                          if (kit) {
                            setExpandedAlertId((prev) => (prev === al.id ? null : al.id));
                          } else {
                            onOpenChatWithPrompt(al.action_prompt);
                          }
                        }}
                        style={styles.alertMain}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text
                            numberOfLines={1}
                            style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
                            {al.source_badge} · {al.urgency_tag} · {al.title}
                          </Text>
                          <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                            {kit?.deadline_label ? `${kit.audience_label} · ${kit.deadline_label}` : al.fact}
                          </Text>
                        </View>
                        {kit ? (
                          <SymbolIcon
                            name={expanded ? 'chevron.up' : 'chevron.down'}
                            size={12}
                            color={colors.textDim}
                          />
                        ) : null}
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={6}
                        onPress={() => {
                          triggerLightHaptic();
                          onOpenChatWithPrompt(al.action_prompt);
                        }}>
                        <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                          {al.action_label}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`标记${al.title}已处理`}
                        hitSlop={8}
                        disabled={busyKey === `alert:${al.id}`}
                        onPress={() => void handleDismissAlert('alert', al.id, al.signal_id)}
                        style={styles.iconAction}>
                        <SymbolIcon name="checkmark.circle" size={16} color={colors.textMuted} />
                      </Pressable>
                    </View>
                    {kit && expanded ? (
                      <View style={[styles.kitPanel, { borderTopColor: colors.border }]}>
                        <View style={styles.kitMetaRow}>
                          <Pill label={kit.audience_label} tone="neutral" />
                          {kit.deadline_label ? (
                            <Pill label={kit.deadline_label} tone={kit.is_overdue ? 'accent' : 'neutral'} />
                          ) : null}
                        </View>
                        {kit.checklist.map((step) => (
                          <Text key={step} style={[typography.caption2, { color: colors.textMuted }]}>
                            · {step}
                          </Text>
                        ))}
                        {kit.draft_text ? (
                          <View
                            style={[
                              styles.kitDraftBox,
                              {
                                backgroundColor: colors.surfaceSoft,
                                borderColor: colors.border,
                                borderRadius: radii.sm,
                              },
                            ]}>
                            <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                              {kit.draft_title || '草稿（仅复制，不自动发送）'}
                            </Text>
                            <Text style={[typography.caption2, { color: colors.text }]}>
                              {kit.draft_text}
                            </Text>
                          </View>
                        ) : null}
                        <View style={styles.kitBtnRow}>
                          {kit.draft_text ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => void handleCopyKitDraft(kit.draft_text!)}
                              style={[styles.kitBtn, { borderColor: colors.accentBorder, borderRadius: radii.sm }]}>
                              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                                复制草稿
                              </Text>
                            </Pressable>
                          ) : null}
                          <Pressable
                            accessibilityRole="button"
                            disabled={taskBusy}
                            onPress={() =>
                              void handleConvertKitToTask({
                                alertId: al.id,
                                signalId: al.signal_id,
                                fallbackTitle: al.title,
                                fallbackNote: al.fact,
                                kit,
                                markDone: true,
                              })
                            }
                            style={[styles.kitBtn, { borderColor: colors.border, borderRadius: radii.sm }]}>
                            <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                              {taskBusy ? '处理中…' : '转待办并完成'}
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })}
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
                {busyKey === 'build' ? '刷新中…' : '刷新今日文件'}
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
                添加通知
              </Text>
            </Pressable>
          </View>
        </View>
      </Card>

      {/* Paste DingTalk Notice Modal */}
      <Sheet
        visible={clipSheetOpen}
        onClose={() => setClipSheetOpen(false)}
        title="添加通知">
        <View style={{ gap: spacing.md }}>
          <Text style={[typography.footnote, { color: colors.textMuted }]}>
            粘贴钉钉、飞书或学校通知，自动识别截止时间。
          </Text>
          <TextInput
            multiline
            numberOfLines={4}
            value={clipDraft}
            onChangeText={setClipDraft}
            placeholder="例如：请各位数学老师明天 17:00 前提交七年级阶段质量分析表"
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
            title={busyKey === 'clip' ? '添加中…' : '添加'}
            variant="primary"
            fullWidth
            disabled={!clipDraft.trim() || busyKey === 'clip'}
            onPress={() => void handleIngestNotice(clipDraft, false)}
          />
        </View>
      </Sheet>

      {/* Pending Signals Sheet */}
      <Sheet
        visible={pendingSheetOpen}
        onClose={() => setPendingSheetOpen(false)}
        title="待处理提醒">
        <View style={{ gap: spacing.sm }}>
          {visiblePendingSignals.length === 0 ? (
            <Text style={[typography.footnote, { color: colors.textMuted, paddingVertical: 12 }]}>
              暂无待处理提醒
            </Text>
          ) : (
            <>
              <View style={styles.pendingHeader}>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  点条目可展开草稿与转待办
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={busyKey === 'sig:all'}
                  onPress={() => void handleClearAllSignals()}
                  hitSlop={6}>
                  <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                    {busyKey === 'sig:all' ? '处理中…' : '全部已处理'}
                  </Text>
                </Pressable>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChipRow}>
                {(
                  [
                    ['all', '全部', visiblePendingSignals.length],
                    ['dingtalk', '钉钉', visiblePendingSignals.filter((s) => s.source_kind === 'dingtalk').length],
                    ['feishu', '飞书', visiblePendingSignals.filter((s) => s.source_kind === 'feishu').length],
                    ['desktop_folder', '电脑文件', visiblePendingSignals.filter((s) => s.source_kind === 'desktop_folder').length],
                    ['zhixue', '智学网', visiblePendingSignals.filter((s) => s.source_kind === 'zhixue').length],
                  ] as const
                )
                  .filter(([k, , cnt]) => k === 'all' || cnt > 0)
                  .map(([k, label, cnt]) => {
                    const active = pendingSourceFilter === k;
                    return (
                      <Pressable
                        key={k}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerLightHaptic();
                          setPendingSourceFilter(k);
                        }}
                        style={[
                          styles.filterChip,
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
                              fontVariant: ['tabular-nums'],
                            },
                          ]}>
                          {label} {cnt}
                        </Text>
                      </Pressable>
                    );
                  })}
              </ScrollView>
              <ScrollView style={{ maxHeight: 400 }} contentContainerStyle={{ gap: 8 }}>
                {visiblePendingSignals
                  .filter((s) => pendingSourceFilter === 'all' || s.source_kind === pendingSourceFilter)
                  .map((sig) => {
                    const kit = sig.action_kit;
                    const expanded = expandedSignalId === sig.signal_id;
                    const taskBusy = busyKey === `task:${sig.signal_id}`;
                    return (
                      <View
                        key={sig.signal_id}
                        style={[
                          styles.pendingCard,
                          {
                            backgroundColor: colors.surfaceSoft,
                            borderColor: colors.border,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        <View style={styles.pendingTopRow}>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => {
                              triggerLightHaptic();
                              setExpandedSignalId((prev) =>
                                prev === sig.signal_id ? null : sig.signal_id,
                              );
                            }}
                            style={{ flex: 1, gap: 2 }}>
                            <Text
                              numberOfLines={1}
                              style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                              {formatSourceKindLabel(sig.source_kind)}
                              {kit?.deadline_label
                                ? ` · ${kit.deadline_label}`
                                : sig.due_date
                                  ? ` · ${sig.due_date}${sig.due_time ? ` ${sig.due_time}` : ''}`
                                  : ''}
                              {kit?.audience_label ? ` · ${kit.audience_label}` : ''}
                            </Text>
                            <Text
                              numberOfLines={2}
                              style={[typography.footnote, { color: colors.text, fontWeight: '600' }]}>
                              {sig.title}
                            </Text>
                            {sig.summary ? (
                              <Text
                                numberOfLines={expanded ? 4 : 1}
                                style={[typography.caption2, { color: colors.textMuted }]}>
                                {sig.summary}
                              </Text>
                            ) : null}
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`标记${sig.title}已处理`}
                            hitSlop={6}
                            disabled={busyKey === `sig:${sig.signal_id}`}
                            onPress={() => void handleDismissSignal(sig.signal_id)}
                            style={[
                              styles.pendingDoneBtn,
                              { borderColor: colors.border, borderRadius: radii.sm },
                            ]}>
                            <SymbolIcon name="checkmark.circle" size={14} color={colors.textMuted} />
                            <Text style={[typography.caption2, { color: colors.textMuted, fontWeight: '600' }]}>
                              已处理
                            </Text>
                          </Pressable>
                        </View>
                        {kit && expanded ? (
                          <View style={[styles.kitPanel, { borderTopColor: colors.border }]}>
                            {kit.checklist.map((step) => (
                              <Text key={step} style={[typography.caption2, { color: colors.textMuted }]}>
                                · {step}
                              </Text>
                            ))}
                            {kit.draft_text ? (
                              <View
                                style={[
                                  styles.kitDraftBox,
                                  {
                                    backgroundColor: colors.surface,
                                    borderColor: colors.border,
                                    borderRadius: radii.sm,
                                  },
                                ]}>
                                <Text style={[typography.caption2, { color: colors.textDim, fontWeight: '600' }]}>
                                  {kit.draft_title || '草稿（仅复制，不自动发送）'}
                                </Text>
                                <Text style={[typography.caption2, { color: colors.text }]}>
                                  {kit.draft_text}
                                </Text>
                              </View>
                            ) : null}
                            <View style={styles.kitBtnRow}>
                              {kit.draft_text ? (
                                <Pressable
                                  accessibilityRole="button"
                                  onPress={() => void handleCopyKitDraft(kit.draft_text!)}
                                  style={[styles.kitBtn, { borderColor: colors.accentBorder, borderRadius: radii.sm }]}>
                                  <Text style={[typography.caption2, { color: colors.accent, fontWeight: '600' }]}>
                                    复制草稿
                                  </Text>
                                </Pressable>
                              ) : null}
                              <Pressable
                                accessibilityRole="button"
                                disabled={taskBusy}
                                onPress={() =>
                                  void handleConvertKitToTask({
                                    signalId: sig.signal_id,
                                    fallbackTitle: sig.title,
                                    fallbackNote: sig.summary,
                                    kit,
                                    markDone: true,
                                  })
                                }
                                style={[styles.kitBtn, { borderColor: colors.border, borderRadius: radii.sm }]}>
                                <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                                  {taskBusy ? '处理中…' : '转待办并完成'}
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
              </ScrollView>
            </>
          )}
        </View>
      </Sheet>

      {/* Morning Desk Settings Modal */}
      <Sheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="早间设置">
        <View style={{ gap: spacing.md }}>
          <View style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <Text style={[typography.body, { color: colors.text, fontWeight: '600' }]}>
                早间自动整理
              </Text>
              <Text style={[typography.caption1, { color: colors.textMuted }]}>
                06:15 汇总课表、学情与待交文档（不自编题目）
              </Text>
            </View>
            <Switch
              value={settings?.enabled !== false}
              onValueChange={(v) => void handleSaveSettingsPatch({ enabled: v })}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={[typography.caption1, { color: colors.textMuted, fontWeight: '600' }]}>
              提醒时间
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
              每天最多提前准备几份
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
              信息来源
            </Text>
            {(
              [
                ['dingtalk', '钉钉待办 / 日程 / 通知'],
                ['timetable', '固定周课表'],
                ['zhixue', '智学网错题与薄弱点'],
                ['desktop_folder', '电脑桌面文件夹'],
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
  timelineHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  timelineDismiss: {
    padding: 1,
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
  alertWrap: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  alertTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  alertMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterChipRow: {
    gap: 6,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pendingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pendingCard: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  pendingTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pendingDoneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  kitPanel: {
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  kitMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  kitDraftBox: {
    padding: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  kitBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 2,
  },
  kitBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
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
