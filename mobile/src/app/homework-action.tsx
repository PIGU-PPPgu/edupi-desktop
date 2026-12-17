import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { File as ExpoFile, Paths } from 'expo-file-system';
import { type Href, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { previewLocalFile } from 'edupi-duplex-audio';
import {
  detectZhixueHomeworkChains,
  executeHomeworkProposal,
  fetchHomeworkActionChains,
  signMaterialFile,
  skipHomeworkProposal,
  undoHomeworkProposal,
  updateHomeworkChainStatus,
  type HomeworkParentDraftItem,
  type L4ActionChain,
  type L4ActionProposal,
  type L4ChainStatus,
  type L4ChainsResponse,
  type L4ProposalId,
  type L4ProposalStatus,
  type TieredStudentItem,
} from '@/api';
import { triggerHeadlessJob } from '@/api/headlessJobs';
import { HeadlessJobsBanner } from '@/components/HeadlessJobsBanner';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Pill,
  type PillTone,
  Screen,
  SectionHeader,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { extractFilesFromMarkdown } from '@/utils/chatFileBlocks';
import { buildHomeworkVariantPdfPrompt } from '@/utils/studentDossierHelpers';

const RESOLVED_WEAK_TOPICS_KEY = 'edupi_hw_resolved_weak_topics_v1';

type StatusFilter = 'active' | 'resolved' | 'all';
type StudentTierKey = 'missing' | 'retry' | 'focus' | 'excellent';

interface VariantPdfInfo {
  fileName: string;
  signedUrl: string;
  storagePath: string;
}

const STATUS_FILTERS: readonly { key: StatusFilter; label: string }[] = [
  { key: 'active', label: '待处理' },
  { key: 'resolved', label: '已结案' },
  { key: 'all', label: '全部' },
];

const PROPOSAL_ACTION_LABELS: Record<L4ProposalId, string> = {
  sync_points: '预览并入账',
  generate_variant_pdf: '生成变式卷 PDF',
  parent_drafts: '查看草稿',
  append_comment_evidence: '写入评语素材',
  refresh_meeting_snapshot: '立即刷新',
  create_followup_task: '建立提醒',
};

function formatMonthDay(raw: string | null | undefined): string {
  if (!raw) return '暂无';
  const trimmed = String(raw).trim();
  const isoMatch = trimmed.match(/^\d{4}-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return '暂无';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

function formatScoreRate(rate: number | null | undefined): string {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return '';
  const rounded = Math.round(rate * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

function getChainStatusMeta(status: L4ChainStatus): { label: string; tone: PillTone } {
  switch (status) {
    case 'resolved':
      return { label: '已处理', tone: 'success' };
    case 'dismissed':
      return { label: '已忽略', tone: 'neutral' };
    case 'follow_up_due':
      return { label: '待复核', tone: 'warning' };
    case 'in_progress':
      return { label: '处理中', tone: 'accent' };
    default:
      return { label: '待处理', tone: 'warning' };
  }
}

function getProposalStatusMeta(status: L4ProposalStatus): { label: string; tone: PillTone } {
  switch (status) {
    case 'applied':
      return { label: '已执行', tone: 'success' };
    case 'skipped':
      return { label: '已忽略', tone: 'neutral' };
    case 'undone':
      return { label: '已撤销', tone: 'warning' };
    default:
      return { label: '待执行', tone: 'neutral' };
  }
}

function sanitizeCacheName(id: string, fileName: string): string {
  const cleanId = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'doc';
  const extMatch = fileName.match(/(\.[a-zA-Z0-9]{2,6})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '.pdf';
  const stem = fileName
    .replace(/(\.[a-zA-Z0-9]{2,6})$/, '')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .slice(0, 40);
  return `${stem || cleanId}_${cleanId}${ext}`;
}

function parseParentDrafts(raw: unknown): HomeworkParentDraftItem[] {
  if (!Array.isArray(raw)) return [];
  const out: HomeworkParentDraftItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const text = typeof rec.text === 'string' ? rec.text.trim() : '';
    if (!name || !text) continue;
    const kind = rec.kind === 'retry' ? 'retry' : 'missing';
    out.push({ name, kind, text });
  }
  return out;
}

function parseVariantPdfInfo(
  result: Record<string, unknown> | null | undefined,
  fileCard?: string | null,
  cached?: VariantPdfInfo | null,
): VariantPdfInfo | null {
  const res = result ?? {};
  const cardSource =
    typeof fileCard === 'string' && fileCard.trim()
      ? fileCard
      : typeof res.file_card === 'string' && res.file_card.trim()
        ? res.file_card
        : '';
  const parsedFromCard = cardSource ? extractFilesFromMarkdown(cardSource).files[0] : undefined;

  const signedUrl =
    (typeof res.signed_url === 'string' && res.signed_url.trim()) ||
    parsedFromCard?.signed_url ||
    cached?.signedUrl ||
    '';
  const storagePath =
    (typeof res.storage_path === 'string' && res.storage_path.trim()) ||
    (typeof res.storage_key === 'string' && res.storage_key.trim()) ||
    parsedFromCard?.storage_path ||
    cached?.storagePath ||
    '';
  const fileName =
    (typeof res.file_name === 'string' && res.file_name.trim()) ||
    parsedFromCard?.file_name ||
    cached?.fileName ||
    (typeof res.title === 'string' && res.title.trim() ? `${res.title.trim()}.pdf` : '');

  if (!signedUrl && !storagePath && !fileName) return null;
  return {
    fileName: fileName || '变式巩固小练.pdf',
    signedUrl,
    storagePath,
  };
}

function readResultSummary(result: Record<string, unknown> | null | undefined): string {
  if (!result || typeof result !== 'object') return '';
  const candidates = [result.summary_line, result.summary, result.message];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return '';
}

function readPointsRules(proposal: L4ActionProposal | undefined): {
  excellent: number;
  onTime: number;
  missing: number;
} {
  const raw = proposal?.payload?.rules;
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>;
    return {
      excellent: typeof r.excellent === 'number' && Number.isFinite(r.excellent) ? Math.trunc(r.excellent) : 2,
      onTime: typeof r.on_time === 'number' && Number.isFinite(r.on_time) ? Math.trunc(r.on_time) : 1,
      missing: typeof r.missing === 'number' && Number.isFinite(r.missing) ? Math.trunc(r.missing) : -1,
    };
  }
  return { excellent: 2, onTime: 1, missing: -1 };
}

function getTomorrowMorningIso(): string {
  const next = new Date();
  next.setDate(next.getDate() + 1);
  next.setHours(7, 45, 0, 0);
  return next.toISOString();
}

export default function HomeworkActionScreen() {
  const router = useRouter();
  const { workspaceId } = useSession();
  const { colors, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [selectedChainId, setSelectedChainId] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [busyProposalKey, setBusyProposalKey] = useState<string | null>(null);
  const [busyStatusAction, setBusyStatusAction] = useState<string | null>(null);
  const [previewingPdfKey, setPreviewingPdfKey] = useState<string | null>(null);

  const [rosterExpanded, setRosterExpanded] = useState(true);
  const [tierSelection, setTierSelection] = useState<{
    chainId: string;
    tier: StudentTierKey;
  } | null>(null);

  const [includeOnTimeByChain, setIncludeOnTimeByChain] = useState<Record<string, boolean>>({});
  const [excludedNamesByChain, setExcludedNamesByChain] = useState<Record<string, string[]>>({});
  const [pointsSheetOpen, setPointsSheetOpen] = useState(false);

  const [draftsSheetOpen, setDraftsSheetOpen] = useState(false);
  const [copiedDraftName, setCopiedDraftName] = useState<string | null>(null);
  const [localDraftsByChain, setLocalDraftsByChain] = useState<
    Record<string, HomeworkParentDraftItem[]>
  >({});
  const [localPdfByChain, setLocalPdfByChain] = useState<Record<string, VariantPdfInfo>>({});
  const [resolvedWeakKeys, setResolvedWeakKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(RESOLVED_WEAK_TOPICS_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setResolvedWeakKeys(parsed as Record<string, boolean>);
        }
      })
      .catch(() => {
        // Ignore corrupted cache
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleWeakTopicResolved = useCallback(
    (chainId: string, topicName: string) => {
      const key = `${chainId}::${topicName.trim()}`;
      triggerLightHaptic();
      setResolvedWeakKeys((prev) => {
        const nextVal = !prev[key];
        const next = { ...prev };
        if (nextVal) {
          next[key] = true;
        } else {
          delete next[key];
        }
        void SecureStore.setItemAsync(RESOLVED_WEAK_TOPICS_KEY, JSON.stringify(next)).catch(
          () => {},
        );
        showToast(
          nextVal ? `「${topicName}」已标记巩固销项` : `「${topicName}」已恢复待巩固`,
          'info',
        );
        return next;
      });
    },
    [showToast],
  );

  const queryKey = useMemo(
    () => ['l4-chains', workspaceId, statusFilter] as const,
    [workspaceId, statusFilter],
  );

  const chainsQuery = useQuery({
    queryKey,
    enabled: Boolean(workspaceId),
    queryFn: () => fetchHomeworkActionChains(workspaceId!, statusFilter),
    staleTime: 30_000,
  });

  const chains = useMemo(() => chainsQuery.data?.chains ?? [], [chainsQuery.data?.chains]);

  const activeChain: L4ActionChain | null = useMemo(() => {
    if (!chains.length) return null;
    if (selectedChainId) {
      const matched = chains.find((c) => c.chain_id === selectedChainId);
      if (matched) return matched;
    }
    return chains[0];
  }, [chains, selectedChainId]);

  const patchChainInCache = useCallback(
    (updated: L4ActionChain) => {
      queryClient.setQueryData<L4ChainsResponse | undefined>(queryKey, (prev) => {
        if (!prev) return prev;
        const exists = prev.chains.some((c) => c.chain_id === updated.chain_id);
        const nextChains = exists
          ? prev.chains.map((c) => (c.chain_id === updated.chain_id ? updated : c))
          : [updated, ...prev.chains];
        return { ...prev, chains: nextChains };
      });
      void queryClient.invalidateQueries({ queryKey: ['l4-chains', workspaceId] });
    },
    [queryClient, queryKey, workspaceId],
  );

  const handleRefresh = useCallback(() => {
    void chainsQuery.refetch();
  }, [chainsQuery]);

  const handleDetectNew = useCallback(async () => {
    if (!workspaceId || detecting) return;
    triggerLightHaptic();
    setDetecting(true);
    try {
      const res = await detectZhixueHomeworkChains(workspaceId);
      await queryClient.invalidateQueries({ queryKey: ['l4-chains', workspaceId] });
      if (res.chains?.length && statusFilter !== 'resolved') {
        setSelectedChainId(res.chains[0].chain_id);
      }
      triggerSuccessHaptic();
      showToast(
        res.created_count > 0
          ? `检测到 ${res.created_count} 份新作业扫描`
          : `已检查智学网，共 ${res.total_chains} 条记录`,
        'success',
      );
    } catch (err) {
      triggerErrorHaptic();
      showToast(err instanceof Error ? err.message : '检测新作业失败', 'error');
    } finally {
      setDetecting(false);
    }
  }, [detecting, queryClient, showToast, statusFilter, workspaceId]);

  const facts = activeChain?.facts_json;
  const missingStudents = useMemo(() => facts?.missing_students ?? [], [facts?.missing_students]);
  const retryStudents = useMemo(() => facts?.retry_students ?? [], [facts?.retry_students]);
  const focusStudents = useMemo(() => facts?.focus_students ?? [], [facts?.focus_students]);
  const excellentStudents = useMemo(
    () => facts?.excellent_students ?? [],
    [facts?.excellent_students],
  );
  const okStudents = useMemo(() => facts?.ok_students ?? [], [facts?.ok_students]);
  const onTimeStudents = useMemo(
    () => [...okStudents, ...focusStudents],
    [focusStudents, okStudents],
  );
  const weakTopics = useMemo(() => facts?.weak_topics ?? [], [facts?.weak_topics]);
  const streakAlerts = useMemo(() => facts?.streak_alerts ?? [], [facts?.streak_alerts]);

  const submittedCount =
    typeof facts?.submitted_count === 'number'
      ? facts.submitted_count
      : retryStudents.length + focusStudents.length + excellentStudents.length + okStudents.length;
  const missingCount =
    typeof facts?.missing_count === 'number' ? facts.missing_count : missingStudents.length;

  const tierTabs = useMemo(
    (): { key: StudentTierKey; label: string; items: TieredStudentItem[] }[] => [
      { key: 'missing', label: '未交', items: missingStudents },
      { key: 'retry', label: '待订正', items: retryStudents },
      { key: 'focus', label: '需巩固', items: focusStudents },
      { key: 'excellent', label: '优秀', items: excellentStudents },
    ],
    [excellentStudents, focusStudents, missingStudents, retryStudents],
  );

  const totalTierCount =
    missingStudents.length +
    retryStudents.length +
    focusStudents.length +
    excellentStudents.length;

  const activeTierKey: StudentTierKey = useMemo(() => {
    if (activeChain && tierSelection && tierSelection.chainId === activeChain.chain_id) {
      return tierSelection.tier;
    }
    const firstNonEmpty = tierTabs.find((t) => t.items.length > 0);
    return firstNonEmpty?.key ?? 'missing';
  }, [activeChain, tierSelection, tierTabs]);

  const activeTierStudents = useMemo(
    () => tierTabs.find((t) => t.key === activeTierKey)?.items ?? [],
    [activeTierKey, tierTabs],
  );

  const proposals = useMemo(() => {
    const seen = new Set<string>();
    const list: L4ActionProposal[] = [];
    for (const p of activeChain?.proposals_json ?? []) {
      if (!p?.id || seen.has(p.id)) continue;
      seen.add(p.id);
      list.push(p);
    }
    return list;
  }, [activeChain?.proposals_json]);

  const syncPointsProposal = useMemo(
    () => proposals.find((p) => p.id === 'sync_points'),
    [proposals],
  );
  const parentDraftsProposal = useMemo(
    () => proposals.find((p) => p.id === 'parent_drafts'),
    [proposals],
  );

  const includeOnTime = activeChain
    ? (includeOnTimeByChain[activeChain.chain_id] ??
      Boolean(syncPointsProposal?.payload?.include_on_time))
    : false;

  const setIncludeOnTime = useCallback(
    (next: boolean) => {
      if (!activeChain) return;
      setIncludeOnTimeByChain((prev) => ({ ...prev, [activeChain.chain_id]: next }));
    },
    [activeChain],
  );

  const excludedNames = useMemo(
    () => (activeChain ? (excludedNamesByChain[activeChain.chain_id] ?? []) : []),
    [activeChain, excludedNamesByChain],
  );

  const excludedSet = useMemo(() => new Set(excludedNames), [excludedNames]);

  const toggleExcludedStudent = useCallback(
    (name: string) => {
      if (!activeChain) return;
      triggerSelectionHaptic();
      setExcludedNamesByChain((prev) => {
        const cur = prev[activeChain.chain_id] ?? [];
        const exists = cur.includes(name);
        const next = exists ? cur.filter((n) => n !== name) : [...cur, name];
        return { ...prev, [activeChain.chain_id]: next };
      });
    },
    [activeChain],
  );

  const clearExcludedStudents = useCallback(() => {
    if (!activeChain) return;
    triggerLightHaptic();
    setExcludedNamesByChain((prev) => ({ ...prev, [activeChain.chain_id]: [] }));
  }, [activeChain]);

  const pointsRules = useMemo(
    () => readPointsRules(syncPointsProposal),
    [syncPointsProposal],
  );

  const pointsCounts = useMemo(() => {
    const ex = excellentStudents.filter((s) => !excludedSet.has(s.name)).length;
    const on = includeOnTime ? onTimeStudents.filter((s) => !excludedSet.has(s.name)).length : 0;
    const mi = missingStudents.filter((s) => !excludedSet.has(s.name)).length;
    return {
      excellent: ex,
      onTime: on,
      missing: mi,
      total: ex + on + mi,
    };
  }, [excellentStudents, excludedSet, includeOnTime, missingStudents, onTimeStudents]);

  const currentParentDrafts = useMemo(() => {
    if (!activeChain) return [];
    const fromResult = parseParentDrafts(parentDraftsProposal?.result?.drafts);
    if (fromResult.length > 0) return fromResult;
    const fromPayload = parseParentDrafts(parentDraftsProposal?.payload?.drafts);
    if (fromPayload.length > 0) return fromPayload;
    return localDraftsByChain[activeChain.chain_id] ?? [];
  }, [activeChain, localDraftsByChain, parentDraftsProposal]);

  const handleExecuteProposal = useCallback(
    async (
      chain: L4ActionChain,
      proposalId: L4ProposalId,
      options?: {
        include_on_time?: boolean;
        excellent_delta?: number;
        on_time_delta?: number;
        missing_delta?: number;
        excluded_names?: string[];
      },
    ): Promise<boolean> => {
      if (!workspaceId || busyProposalKey) return false;
      const key = `${chain.chain_id}:${proposalId}`;
      setBusyProposalKey(key);
      try {
        const res = await executeHomeworkProposal(workspaceId, {
          chainId: chain.chain_id,
          proposalId,
          options,
        });
        patchChainInCache(res.chain);

        if (proposalId === 'generate_variant_pdf') {
          const pdfInfo = parseVariantPdfInfo(res.result, res.file_card);
          if (pdfInfo) {
            setLocalPdfByChain((prev) => ({ ...prev, [chain.chain_id]: pdfInfo }));
          }
        }
        if (proposalId === 'parent_drafts') {
          const drafts = parseParentDrafts(res.result?.drafts);
          if (drafts.length > 0) {
            setLocalDraftsByChain((prev) => ({ ...prev, [chain.chain_id]: drafts }));
          }
        }
        if (
          proposalId === 'sync_points' ||
          proposalId === 'append_comment_evidence' ||
          proposalId === 'refresh_meeting_snapshot'
        ) {
          void queryClient.invalidateQueries({ queryKey: ['classroom-studios', workspaceId] });
        }

        triggerSuccessHaptic();
        const detail = readResultSummary(res.result);
        const fallbackMsg: Record<L4ProposalId, string> = {
          sync_points: '积分已入账，可随时撤销',
          generate_variant_pdf: '变式卷 PDF 已生成',
          parent_drafts: '提醒草稿已标为已用',
          append_comment_evidence: '已写入评语素材库',
          refresh_meeting_snapshot: '已刷新家长会汇总数据',
          create_followup_task: '已建立次日课前提醒',
        };
        showToast(detail || fallbackMsg[proposalId], 'success');
        return true;
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '执行失败，请稍后重试', 'error');
        return false;
      } finally {
        setBusyProposalKey(null);
      }
    },
    [busyProposalKey, patchChainInCache, queryClient, showToast, workspaceId],
  );

  const handleUndoPoints = useCallback(
    async (chain: L4ActionChain) => {
      if (!workspaceId || busyProposalKey) return;
      const key = `${chain.chain_id}:sync_points`;
      setBusyProposalKey(key);
      try {
        const res = await undoHomeworkProposal(workspaceId, {
          chainId: chain.chain_id,
          proposalId: 'sync_points',
        });
        patchChainInCache(res.chain);
        void queryClient.invalidateQueries({ queryKey: ['classroom-studios', workspaceId] });
        triggerSuccessHaptic();
        showToast(
          res.reverted_count > 0 ? `已撤销 ${res.reverted_count} 人积分` : '已撤销本次入账记录',
          'success',
        );
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '撤销失败', 'error');
      } finally {
        setBusyProposalKey(null);
      }
    },
    [busyProposalKey, patchChainInCache, queryClient, showToast, workspaceId],
  );

  const handleSkipProposal = useCallback(
    async (chain: L4ActionChain, proposalId: L4ProposalId) => {
      if (!workspaceId || busyProposalKey) return;
      triggerLightHaptic();
      const key = `${chain.chain_id}:${proposalId}`;
      setBusyProposalKey(key);
      try {
        const res = await skipHomeworkProposal(workspaceId, {
          chainId: chain.chain_id,
          proposalId,
        });
        patchChainInCache(res.chain);
        showToast('已忽略该项', 'info');
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '操作失败', 'error');
      } finally {
        setBusyProposalKey(null);
      }
    },
    [busyProposalKey, patchChainInCache, showToast, workspaceId],
  );

  const handlePreviewVariantPdf = useCallback(
    async (chainId: string, info: VariantPdfInfo) => {
      if (previewingPdfKey) return;
      triggerLightHaptic();
      setPreviewingPdfKey(chainId);
      try {
        const dest = new ExpoFile(Paths.cache, sanitizeCacheName(chainId, info.fileName));
        const tryDownload = async (url: string): Promise<ExpoFile> => {
          const downloaded = await ExpoFile.downloadFileAsync(url, dest, { idempotent: true });
          if (!downloaded.exists || downloaded.size <= 0) {
            throw new Error('下载内容为空');
          }
          return downloaded;
        };

        let localUri = '';
        if (info.signedUrl) {
          try {
            const downloaded = await tryDownload(info.signedUrl);
            localUri = downloaded.uri;
          } catch {
            // Signed URL may have expired; fall through to refresh below
          }
        }
        if (!localUri && workspaceId && info.storagePath) {
          const signed = await signMaterialFile(workspaceId, info.storagePath);
          if (signed?.signed_url) {
            const downloaded = await tryDownload(signed.signed_url);
            localUri = downloaded.uri;
            setLocalPdfByChain((prev) => ({
              ...prev,
              [chainId]: { ...info, signedUrl: signed.signed_url },
            }));
          }
        }
        if (!localUri) {
          throw new Error('PDF 下载链接暂不可用，请刷新后重试');
        }

        let opened = false;
        try {
          triggerSuccessHaptic();
          opened = await previewLocalFile(localUri, info.fileName);
        } catch {
          opened = false;
        }
        if (opened) return;

        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(localUri, {
            mimeType: 'application/pdf',
            UTI: 'com.adobe.pdf',
            dialogTitle: info.fileName,
          });
          return;
        }
        showToast('已下载到本地缓存', 'info');
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '预览 PDF 失败', 'error');
      } finally {
        setPreviewingPdfKey(null);
      }
    },
    [previewingPdfKey, showToast, workspaceId],
  );

  const handleCopyDraft = useCallback(
    async (draft: HomeworkParentDraftItem) => {
      await Clipboard.setStringAsync(draft.text);
      triggerSuccessHaptic();
      setCopiedDraftName(draft.name);
      showToast(`已复制 ${draft.name} 的提醒草稿`, 'success');
    },
    [showToast],
  );

  const handleOpenDraftsSheet = useCallback(
    async (chain: L4ActionChain, proposal: L4ActionProposal) => {
      triggerLightHaptic();
      const existing = [
        ...parseParentDrafts(proposal.result?.drafts),
        ...parseParentDrafts(proposal.payload?.drafts),
        ...(localDraftsByChain[chain.chain_id] ?? []),
      ];
      setCopiedDraftName(null);
      setDraftsSheetOpen(true);
      if (existing.length === 0 && workspaceId && !busyProposalKey) {
        await handleExecuteProposal(chain, 'parent_drafts');
      }
    },
    [busyProposalKey, handleExecuteProposal, localDraftsByChain, workspaceId],
  );

  const handleUpdateChainStatus = useCallback(
    async (
      chain: L4ActionChain,
      nextStatus: 'in_progress' | 'follow_up_due' | 'resolved' | 'dismissed',
      nextFollowupAt?: string | null,
    ) => {
      if (!workspaceId || busyStatusAction) return;
      setBusyStatusAction(nextStatus);
      try {
        const res = await updateHomeworkChainStatus(workspaceId, {
          chainId: chain.chain_id,
          status: nextStatus,
          nextFollowupAt,
        });
        patchChainInCache(res.chain);
        triggerSuccessHaptic();
        const label =
          nextStatus === 'follow_up_due'
            ? '已设为明日 07:45 课前提醒'
            : nextStatus === 'resolved'
              ? '已标为已处理'
              : nextStatus === 'in_progress'
                ? '已重新打开'
                : '已忽略';
        showToast(label, 'success');
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '更新状态失败', 'error');
      } finally {
        setBusyStatusAction(null);
      }
    },
    [busyStatusAction, patchChainInCache, showToast, workspaceId],
  );

  const latestSyncLabel = formatMonthDay(chainsQuery.data?.latest_zhixue_sync);
  const inboxCount = chainsQuery.data?.perception?.inbox_count ?? 0;
  const isActiveChainOpen =
    activeChain != null &&
    activeChain.status !== 'resolved' &&
    activeChain.status !== 'dismissed';

  return (
    <Screen
      title="作业联动"
      background="plain"
      refreshing={chainsQuery.isRefetching}
      onRefresh={handleRefresh}
      headerLeft={
        <IconButton
          icon="chevron.left"
          accessibilityLabel="返回"
          variant="ghost"
          size={34}
          onPress={() => {
            router.back();
          }}
        />
      }
      headerRight={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="检测新作业"
          disabled={detecting || !workspaceId}
          onPress={() => void handleDetectNew()}
          style={({ pressed }) => [
            styles.headerActionBtn,
            {
              backgroundColor: pressed ? colors.surfaceSoft : colors.surface,
              borderColor: colors.border,
              borderRadius: radii.pill,
              opacity: detecting || !workspaceId ? 0.55 : 1,
            },
          ]}>
          {detecting ? (
            <ActivityIndicator size="small" color={colors.text} />
          ) : (
            <SymbolIcon name="arrow.clockwise" size={12} color={colors.text} weight="semibold" />
          )}
          <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
            {detecting ? '检测中' : '检测新作业'}
          </Text>
        </Pressable>
      }>
      <View style={{ gap: spacing.md }}>
        {/* Perception status strip */}
        <View
          style={[
            styles.perceptionStrip,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.md,
            },
          ]}>
          <View style={[styles.statusDot, { backgroundColor: colors.textMuted }]} />
          <Text
            numberOfLines={1}
            style={[
              typography.caption1,
              { color: colors.textMuted, fontVariant: ['tabular-nums'], flex: 1 },
            ]}>
            {`学情数据更新 ${latestSyncLabel} · 待处理信号 ${inboxCount} 条`}
          </Text>
        </View>

        {/* Status filter pills */}
        <View
          style={[
            styles.filterBar,
            {
              backgroundColor: colors.surfaceSoft,
              borderColor: colors.border,
              borderRadius: radii.md,
            },
          ]}>
          {STATUS_FILTERS.map((f) => {
            const selected = statusFilter === f.key;
            return (
              <Pressable
                key={f.key}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => {
                  triggerSelectionHaptic();
                  setStatusFilter(f.key);
                }}
                style={[
                  styles.filterPill,
                  {
                    borderRadius: radii.sm,
                    backgroundColor: selected ? colors.surface : 'transparent',
                    borderColor: selected ? colors.border : 'transparent',
                  },
                ]}>
                <Text
                  style={[
                    typography.caption1,
                    {
                      color: selected ? colors.text : colors.textMuted,
                      fontWeight: selected ? '600' : '500',
                    },
                  ]}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {chainsQuery.isLoading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        ) : chainsQuery.isError ? (
          <EmptyState
            icon="exclamationmark.triangle"
            title="加载失败"
            message={
              chainsQuery.error instanceof Error ? chainsQuery.error.message : '请下拉刷新重试'
            }
            actionLabel="重试"
            onAction={handleRefresh}
          />
        ) : !activeChain ? (
          <EmptyState
            icon="checklist"
            title={
              statusFilter === 'resolved'
                ? '暂无已结案作业'
                : statusFilter === 'active'
                  ? '暂无待处理作业'
                  : '暂无作业记录'
            }
            message="支持通过拍作业、粘贴成绩表、课堂实录或可选同步智学网生成作业与订正链；也可点下方检测最新记录。"
            actionLabel={statusFilter !== 'resolved' ? (detecting ? '检测中…' : '检测新作业') : undefined}
            onAction={statusFilter !== 'resolved' ? () => void handleDetectNew() : undefined}
          />
        ) : (
          <>
            {/* Multiple chain selector */}
            {chains.length > 1 ? (
              <View style={{ gap: spacing.xs }}>
                <SectionHeader title={`作业扫描（${chains.length}）`} />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: spacing.xs }}>
                  {chains.map((item) => {
                    const selected = item.chain_id === activeChain.chain_id;
                    const miss =
                      item.facts_json?.missing_count ??
                      item.facts_json?.missing_students?.length ??
                      0;
                    const dateText = formatMonthDay(
                      item.facts_json?.deployed_at || item.facts_json?.snapshot_date || item.updated_at,
                    );
                    return (
                      <Pressable
                        key={item.chain_id}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerSelectionHaptic();
                          setSelectedChainId(item.chain_id);
                        }}
                        style={[
                          styles.chainChip,
                          {
                            backgroundColor: selected ? colors.surface : colors.surfaceSoft,
                            borderColor: selected ? colors.borderStrong : colors.border,
                            borderRadius: radii.md,
                          },
                        ]}>
                        <Text
                          numberOfLines={1}
                          style={[
                            typography.footnote,
                            {
                              color: selected ? colors.text : colors.textMuted,
                              fontWeight: selected ? '600' : '500',
                            },
                          ]}>
                          {item.facts_json?.homework_title || item.title}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[
                            typography.caption2,
                            { color: colors.textDim, fontVariant: ['tabular-nums'] },
                          ]}>
                          {[item.class_name, dateText, miss > 0 ? `未交 ${miss}` : '全交']
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            <HeadlessJobsBanner workspaceId={workspaceId} />

            {/* Selected homework scan overview card */}
            <Card variant="surface" padding="md">
              <View style={{ gap: spacing.sm }}>
                <View style={styles.cardHeaderRow}>
                  <Text
                    numberOfLines={1}
                    style={[
                      typography.caption1,
                      { color: colors.textMuted, flex: 1, fontVariant: ['tabular-nums'] },
                    ]}>
                    {[
                      activeChain.class_name || facts?.class_name,
                      activeChain.subject_name || facts?.subject_name,
                      formatMonthDay(
                        facts?.deployed_at || facts?.snapshot_date || activeChain.updated_at,
                      ),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  <Pill
                    label={getChainStatusMeta(activeChain.status).label}
                    tone={getChainStatusMeta(activeChain.status).tone}
                  />
                </View>

                <View style={{ gap: 4 }}>
                  <Text style={[typography.title3, { color: colors.text, fontWeight: '600' }]}>
                    {facts?.homework_title || activeChain.title}
                  </Text>
                  {typeof facts?.avg_score_rate === 'number' || typeof facts?.submit_rate === 'number' ? (
                    <Text
                      style={[
                        typography.caption1,
                        { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                      ]}>
                      {[
                        typeof facts?.submit_rate === 'number'
                          ? `提交率 ${formatScoreRate(facts.submit_rate)}`
                          : '',
                        typeof facts?.avg_score_rate === 'number'
                          ? `均分率 ${formatScoreRate(facts.avg_score_rate)}`
                          : '',
                        typeof facts?.avg_score === 'number' ? `均分 ${facts.avg_score}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  ) : activeChain.summary ? (
                    <Text
                      numberOfLines={2}
                      style={[typography.footnote, { color: colors.textMuted }]}>
                      {activeChain.summary}
                    </Text>
                  ) : null}
                </View>

                {/* 4 hairline metric cells */}
                <View
                  style={[
                    styles.metricStrip,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.canvas,
                      borderRadius: radii.md,
                    },
                  ]}>
                  <View style={styles.metricCell}>
                    <Text
                      style={[
                        typography.title3,
                        { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
                      ]}>
                      {submittedCount}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                      已交
                    </Text>
                  </View>
                  <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />
                  <View style={styles.metricCell}>
                    <Text
                      style={[
                        typography.title3,
                        {
                          color: missingCount > 0 ? colors.danger : colors.text,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        },
                      ]}>
                      {missingCount}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                      未交
                    </Text>
                  </View>
                  <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />
                  <View style={styles.metricCell}>
                    <Text
                      style={[
                        typography.title3,
                        {
                          color: retryStudents.length > 0 ? colors.warning : colors.text,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        },
                      ]}>
                      {retryStudents.length}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                      {'待订正 (<60%)'}
                    </Text>
                  </View>
                  <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />
                  <View style={styles.metricCell}>
                    <Text
                      style={[
                        typography.title3,
                        {
                          color: excellentStudents.length > 0 ? colors.success : colors.text,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        },
                      ]}>
                      {excellentStudents.length}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption2, { color: colors.textMuted }]}>
                      {'优秀 (≥85%)'}
                    </Text>
                  </View>
                </View>

                {/* Weak knowledge points (M109: tappable resolved checklist) */}
                {weakTopics.length > 0 ? (
                  <View style={{ gap: 6 }}>
                    <View style={styles.weakTopicsHeader}>
                      <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                        薄弱知识点
                      </Text>
                      <Text style={[typography.caption2, { color: colors.textMuted }]}>
                        {`点按销项 · 已巩固 ${
                          weakTopics.filter(
                            (wt) => resolvedWeakKeys[`${activeChain.chain_id}::${wt.topic.trim()}`],
                          ).length
                        }/${weakTopics.length}`}
                      </Text>
                    </View>
                    <View style={styles.pillWrap}>
                      {weakTopics.map((wt, idx) => {
                        const rateText =
                          typeof wt.avgScoreRate === 'number'
                            ? ` · 得分 ${formatScoreRate(wt.avgScoreRate)}`
                            : typeof wt.errorRate === 'number'
                              ? ` · 错率 ${formatScoreRate(wt.errorRate)}`
                              : '';
                        const resolved = Boolean(
                          resolvedWeakKeys[`${activeChain.chain_id}::${wt.topic.trim()}`],
                        );
                        return (
                          <Pressable
                            key={`${wt.topic}-${idx}`}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: resolved }}
                            onPress={() =>
                              toggleWeakTopicResolved(activeChain.chain_id, wt.topic)
                            }
                            style={[
                              styles.weakTopicChip,
                              {
                                backgroundColor: resolved
                                  ? colors.surfaceSoft
                                  : colors.canvas,
                                borderColor: resolved ? colors.success : colors.border,
                                borderRadius: radii.pill,
                              },
                            ]}>
                            <SymbolIcon
                              name={resolved ? 'checkmark.circle.fill' : 'circle'}
                              size={12}
                              color={resolved ? colors.success : colors.textMuted}
                              weight="semibold"
                            />
                            <Text
                              style={[
                                typography.caption1,
                                {
                                  color: resolved ? colors.textMuted : colors.text,
                                  textDecorationLine: resolved ? 'line-through' : 'none',
                                },
                              ]}>
                              {`${wt.topic}${rateText}`}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {/* Streak alerts box */}
                {streakAlerts.length > 0 ? (
                  <View
                    style={[
                      styles.alertBox,
                      {
                        backgroundColor: colors.warningSoft,
                        borderColor: colors.border,
                        borderRadius: radii.md,
                      },
                    ]}>
                    <View style={styles.alertHeader}>
                      <SymbolIcon
                        name="exclamationmark.triangle"
                        size={13}
                        color={colors.warning}
                        weight="semibold"
                      />
                      <Text
                        style={[typography.caption1, { color: colors.warning, fontWeight: '600' }]}>
                        {`连续预警（${streakAlerts.length} 人）`}
                      </Text>
                    </View>
                    <View style={{ gap: 6 }}>
                      {streakAlerts.map((al, idx) => (
                        <View key={`${al.name}-${al.kind}-${idx}`} style={{ gap: 1 }}>
                          <Text
                            style={[
                              typography.footnote,
                              { color: colors.text, fontWeight: '600' },
                            ]}>
                            {`${al.name} · 连续 ${al.count} 次${
                              al.kind === 'consecutive_missing' ? '未交' : '得分偏低'
                            }`}
                          </Text>
                          {al.suggestion ? (
                            <Text style={[typography.caption1, { color: colors.textMuted }]}>
                              {al.suggestion}
                            </Text>
                          ) : null}
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {/* Expandable student guidance tabs */}
                {totalTierCount > 0 ? (
                  <View
                    style={[
                      styles.rosterSection,
                      { borderTopColor: colors.separator },
                    ]}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        triggerLightHaptic();
                        setRosterExpanded((prev) => !prev);
                      }}
                      style={styles.rosterToggleRow}>
                      <Text
                        style={[
                          typography.caption1,
                          { color: colors.textDim, fontWeight: '600', fontVariant: ['tabular-nums'] },
                        ]}>
                        {`分层名单（${totalTierCount} 人）`}
                      </Text>
                      <View style={styles.rosterToggleRight}>
                        <Text style={[typography.caption1, { color: colors.textMuted }]}>
                          {rosterExpanded ? '收起' : '展开'}
                        </Text>
                        <SymbolIcon
                          name={rosterExpanded ? 'chevron.up' : 'chevron.down'}
                          size={11}
                          color={colors.textMuted}
                          weight="semibold"
                        />
                      </View>
                    </Pressable>

                    {rosterExpanded ? (
                      <View style={{ gap: spacing.xs }}>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: 6 }}>
                          {tierTabs.map((t) => {
                            const selected = t.key === activeTierKey;
                            return (
                              <Pressable
                                key={t.key}
                                accessibilityRole="tab"
                                accessibilityState={{ selected }}
                                onPress={() => {
                                  triggerSelectionHaptic();
                                  setTierSelection({
                                    chainId: activeChain.chain_id,
                                    tier: t.key,
                                  });
                                }}
                                style={[
                                  styles.tierTab,
                                  {
                                    backgroundColor: selected
                                      ? colors.surfaceSoft
                                      : 'transparent',
                                    borderColor: selected ? colors.borderStrong : colors.border,
                                    borderRadius: radii.sm,
                                  },
                                ]}>
                                <Text
                                  style={[
                                    typography.caption1,
                                    {
                                      color: selected ? colors.text : colors.textMuted,
                                      fontWeight: selected ? '600' : '400',
                                      fontVariant: ['tabular-nums'],
                                    },
                                  ]}>
                                  {`${t.label} ${t.items.length}`}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </ScrollView>

                        {activeTierStudents.length === 0 ? (
                          <Text
                            style={[
                              typography.footnote,
                              { color: colors.textDim, paddingVertical: 8 },
                            ]}>
                            该分组暂无学生
                          </Text>
                        ) : (
                          <View
                            style={[
                              styles.studentListBox,
                              {
                                borderColor: colors.separator,
                                borderRadius: radii.sm,
                              },
                            ]}>
                            {activeTierStudents.map((st, idx) => {
                              const rateLabel =
                                activeTierKey === 'missing'
                                  ? '未交'
                                  : formatScoreRate(st.scoreRate) ||
                                    (typeof st.score === 'number' ? `${st.score} 分` : '');
                              return (
                                <View
                                  key={`${st.name}-${idx}`}
                                  style={[
                                    styles.studentRow,
                                    idx > 0
                                      ? {
                                          borderTopWidth: StyleSheet.hairlineWidth,
                                          borderTopColor: colors.separator,
                                        }
                                      : undefined,
                                  ]}>
                                  <View style={{ flex: 1, gap: 1 }}>
                                    <Text
                                      style={[
                                        typography.footnote,
                                        { color: colors.text, fontWeight: '600' },
                                      ]}>
                                      {st.name}
                                    </Text>
                                    {st.action ? (
                                      <Text
                                        numberOfLines={2}
                                        style={[typography.caption1, { color: colors.textMuted }]}>
                                        {st.action}
                                      </Text>
                                    ) : null}
                                  </View>
                                  {rateLabel ? (
                                    <Text
                                      style={[
                                        typography.caption1,
                                        {
                                          color:
                                            activeTierKey === 'missing'
                                              ? colors.danger
                                              : activeTierKey === 'retry'
                                                ? colors.warning
                                                : activeTierKey === 'excellent'
                                                  ? colors.success
                                                  : colors.textMuted,
                                          fontWeight: '600',
                                          fontVariant: ['tabular-nums'],
                                        },
                                      ]}>
                                      {rateLabel}
                                    </Text>
                                  ) : null}
                                </View>
                              );
                            })}
                          </View>
                        )}
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </Card>

            {/* 6 Connected Proposals List */}
            <View style={{ gap: spacing.xs }}>
              <SectionHeader title={`联动事项（${proposals.length}）`} />
              <View style={{ gap: spacing.sm }}>
                {proposals.map((prop) => {
                  const pKey = `${activeChain.chain_id}:${prop.id}`;
                  const isBusy = busyProposalKey === pKey;
                  const statusMeta = getProposalStatusMeta(prop.status);
                  const resultSummary = readResultSummary(prop.result);
                  const pdfInfo =
                    prop.id === 'generate_variant_pdf'
                      ? parseVariantPdfInfo(
                          prop.result,
                          null,
                          localPdfByChain[activeChain.chain_id],
                        )
                      : null;
                  const isPreviewingPdf =
                    prop.id === 'generate_variant_pdf' &&
                    previewingPdfKey === activeChain.chain_id;
                  const canSkip = prop.status === 'pending' || prop.status === 'undone';

                  return (
                    <Card key={prop.id} variant="surface" padding="sm">
                      <View style={{ gap: spacing.xs }}>
                        <View style={styles.proposalTopRow}>
                          <Text
                            numberOfLines={2}
                            style={[
                              typography.subheadline,
                              { color: colors.text, fontWeight: '600', flex: 1 },
                            ]}>
                            {prop.title}
                          </Text>
                          <Pill label={statusMeta.label} tone={statusMeta.tone} />
                        </View>

                        <Text
                          numberOfLines={2}
                          style={[typography.footnote, { color: colors.textMuted }]}>
                          {prop.summary}
                        </Text>

                        {prop.status === 'applied' && resultSummary ? (
                          <Text style={[typography.caption1, { color: colors.success }]}>
                            {resultSummary}
                          </Text>
                        ) : null}

                        {/* Inline toggle for sync_points */}
                        {prop.id === 'sync_points' && prop.status !== 'applied' ? (
                          <View
                            style={[
                              styles.inlineToggleRow,
                              {
                                backgroundColor: colors.canvas,
                                borderColor: colors.separator,
                                borderRadius: radii.sm,
                              },
                            ]}>
                            <Text style={[typography.caption1, { color: colors.text, flex: 1 }]}>
                              {`同时给按时完成同学 +${pointsRules.onTime}（${onTimeStudents.length} 人）`}
                            </Text>
                            <Switch
                              value={includeOnTime}
                              onValueChange={(val) => {
                                triggerSelectionHaptic();
                                setIncludeOnTime(val);
                              }}
                              trackColor={{ false: colors.borderStrong, true: colors.actionBg }}
                            />
                          </View>
                        ) : null}

                        {/* Spinner notice for long-running PDF generation */}
                        {prop.id === 'generate_variant_pdf' && isBusy ? (
                          <View
                            style={[
                              styles.pdfProgressRow,
                              {
                                backgroundColor: colors.surfaceSoft,
                                borderRadius: radii.sm,
                              },
                            ]}>
                            <ActivityIndicator size="small" color={colors.textMuted} />
                            <Text style={[typography.caption1, { color: colors.textMuted }]}>
                              正在按模板排版 PDF…
                            </Text>
                          </View>
                        ) : null}

                        {/* Actions row */}
                        <View style={styles.proposalActionsRow}>
                          {prop.id === 'sync_points' ? (
                            prop.status === 'applied' ? (
                              <Button
                                title="撤销入账"
                                variant="destructive"
                                size="sm"
                                loading={isBusy}
                                disabled={Boolean(busyProposalKey) && !isBusy}
                                onPress={() => void handleUndoPoints(activeChain)}
                              />
                            ) : (
                              <Button
                                title={prop.status === 'skipped' ? '重新入账' : '预览并入账'}
                                variant="primary"
                                size="sm"
                                loading={isBusy}
                                disabled={Boolean(busyProposalKey) && !isBusy}
                                onPress={() => setPointsSheetOpen(true)}
                              />
                            )
                          ) : prop.id === 'generate_variant_pdf' ? (
                            prop.status === 'applied' ? (
                              <>
                                {pdfInfo ? (
                                  <Button
                                    title={isPreviewingPdf ? '准备预览…' : '预览 PDF'}
                                    icon="eye"
                                    variant="primary"
                                    size="sm"
                                    loading={isPreviewingPdf}
                                    disabled={Boolean(busyProposalKey)}
                                    onPress={() =>
                                      void handlePreviewVariantPdf(activeChain.chain_id, pdfInfo)
                                    }
                                  />
                                ) : null}
                                <Button
                                  title="全网搜变式题出 PDF"
                                  icon="globe.asia.australia.fill"
                                  variant="secondary"
                                  size="sm"
                                  disabled={Boolean(busyProposalKey)}
                                  onPress={() => {
                                    const unresolved = weakTopics
                                      .filter(
                                        (t) =>
                                          !resolvedWeakKeys[
                                            `${activeChain.chain_id}::${t.topic.trim()}`
                                          ],
                                      )
                                      .map((t) => t.topic);
                                    const targetTopics =
                                      unresolved.length > 0
                                        ? unresolved
                                        : weakTopics.map((t) => t.topic);
                                    const hwTitle = facts?.homework_title || activeChain.title;
                                    const prompt = buildHomeworkVariantPdfPrompt({
                                      topic:
                                        targetTopics.length > 0
                                          ? `${hwTitle}（${targetTopics.slice(0, 3).join('、')}）`
                                          : hwTitle,
                                      errorPatterns: targetTopics.slice(0, 4),
                                      count: 3,
                                    });
                                    if (workspaceId) {
                                      void triggerHeadlessJob({
                                        workspaceId,
                                        jobKind: 'variant_practice',
                                        title: `${hwTitle} 变式巩固卷`,
                                        prompt,
                                        className: activeChain.class_name || undefined,
                                      })
                                        .then(() => {
                                          triggerSuccessHaptic();
                                          showToast('已在后台生成变式巩固卷，做好直接预览打印', 'success');
                                        })
                                        .catch(() => {
                                          showToast('后台生成启动失败，请稍后重试');
                                        });
                                      return;
                                    }
                                    router.push({
                                      pathname: '/chat',
                                      params: { prompt, autoSend: '1' },
                                    } as unknown as Href);
                                  }}
                                />
                              </>
                            ) : (
                              <>
                                <Button
                                  title={
                                    isBusy
                                      ? '排版中…'
                                      : prop.status === 'skipped'
                                        ? '重新生成 PDF'
                                        : '生成变式卷 PDF'
                                  }
                                  icon="doc.richtext"
                                  variant="primary"
                                  size="sm"
                                  loading={isBusy}
                                  disabled={Boolean(busyProposalKey) && !isBusy}
                                  onPress={() =>
                                    void handleExecuteProposal(activeChain, 'generate_variant_pdf')
                                  }
                                />
                                <Button
                                  title="全网搜变式题出 PDF"
                                  icon="globe.asia.australia.fill"
                                  variant="secondary"
                                  size="sm"
                                  disabled={Boolean(busyProposalKey)}
                                  onPress={() => {
                                    const unresolved = weakTopics
                                      .filter(
                                        (t) =>
                                          !resolvedWeakKeys[
                                            `${activeChain.chain_id}::${t.topic.trim()}`
                                          ],
                                      )
                                      .map((t) => t.topic);
                                    const targetTopics =
                                      unresolved.length > 0
                                        ? unresolved
                                        : weakTopics.map((t) => t.topic);
                                    const hwTitle = facts?.homework_title || activeChain.title;
                                    const prompt = buildHomeworkVariantPdfPrompt({
                                      topic:
                                        targetTopics.length > 0
                                          ? `${hwTitle}（${targetTopics.slice(0, 3).join('、')}）`
                                          : hwTitle,
                                      errorPatterns: targetTopics.slice(0, 4),
                                      count: 3,
                                    });
                                    if (workspaceId) {
                                      void triggerHeadlessJob({
                                        workspaceId,
                                        jobKind: 'variant_practice',
                                        title: `${hwTitle} 变式巩固卷`,
                                        prompt,
                                        className: activeChain.class_name || undefined,
                                      })
                                        .then(() => {
                                          triggerSuccessHaptic();
                                          showToast('已在后台生成变式巩固卷，做好直接预览打印', 'success');
                                        })
                                        .catch(() => {
                                          showToast('后台生成启动失败，请稍后重试');
                                        });
                                      return;
                                    }
                                    router.push({
                                      pathname: '/chat',
                                      params: { prompt, autoSend: '1' },
                                    } as unknown as Href);
                                  }}
                                />
                              </>
                            )
                          ) : prop.id === 'parent_drafts' ? (
                            <Button
                              title="查看草稿"
                              icon="doc.on.clipboard"
                              variant={prop.status === 'applied' ? 'secondary' : 'primary'}
                              size="sm"
                              loading={isBusy}
                              disabled={Boolean(busyProposalKey) && !isBusy}
                              onPress={() => void handleOpenDraftsSheet(activeChain, prop)}
                            />
                          ) : prop.status === 'applied' ? (
                            <Text style={[typography.caption1, { color: colors.textDim }]}>
                              已完成
                            </Text>
                          ) : (
                            <Button
                              title={
                                prop.status === 'skipped'
                                  ? '重新执行'
                                  : PROPOSAL_ACTION_LABELS[prop.id]
                              }
                              variant="primary"
                              size="sm"
                              loading={isBusy}
                              disabled={Boolean(busyProposalKey) && !isBusy}
                              onPress={() => void handleExecuteProposal(activeChain, prop.id)}
                            />
                          )}

                          {canSkip ? (
                            <Pressable
                              accessibilityRole="button"
                              hitSlop={8}
                              disabled={Boolean(busyProposalKey)}
                              onPress={() => void handleSkipProposal(activeChain, prop.id)}
                              style={{ paddingHorizontal: 8, paddingVertical: 6 }}>
                              <Text
                                style={[
                                  typography.footnote,
                                  {
                                    color: colors.textDim,
                                    opacity: busyProposalKey ? 0.4 : 1,
                                  },
                                ]}>
                                忽略
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                      </View>
                    </Card>
                  );
                })}
              </View>
            </View>

            {/* Bottom action bar on selected chain */}
            <View
              style={[
                styles.bottomActionBar,
                {
                  borderTopColor: colors.separator,
                },
              ]}>
              {isActiveChainOpen ? (
                <>
                  <Button
                    title="明日课前再提醒"
                    variant="secondary"
                    size="md"
                    loading={busyStatusAction === 'follow_up_due'}
                    disabled={Boolean(busyStatusAction)}
                    style={{ flex: 1 }}
                    fullWidth
                    onPress={() =>
                      void handleUpdateChainStatus(
                        activeChain,
                        'follow_up_due',
                        getTomorrowMorningIso(),
                      )
                    }
                  />
                  <Button
                    title="标为已处理"
                    variant="primary"
                    size="md"
                    loading={busyStatusAction === 'resolved'}
                    disabled={Boolean(busyStatusAction)}
                    style={{ flex: 1 }}
                    fullWidth
                    onPress={() => void handleUpdateChainStatus(activeChain, 'resolved')}
                  />
                </>
              ) : (
                <Button
                  title="重新打开此作业"
                  variant="secondary"
                  size="md"
                  loading={busyStatusAction === 'in_progress'}
                  disabled={Boolean(busyStatusAction)}
                  fullWidth
                  onPress={() => void handleUpdateChainStatus(activeChain, 'in_progress')}
                />
              )}
            </View>
          </>
        )}
      </View>

      {/* Points sync confirmation Sheet */}
      <Sheet
        visible={pointsSheetOpen}
        title="确认积分入账"
        onClose={() => setPointsSheetOpen(false)}>
        {activeChain ? (
          <View style={{ gap: spacing.md }}>
            <Text style={[typography.footnote, { color: colors.textMuted }]}>
              点按学生姓名可临时排除；入账后可在「作业联动」一键撤销。
            </Text>

            <View
              style={[
                styles.inlineToggleRow,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderRadius: radii.md,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                },
              ]}>
              <Text style={[typography.subheadline, { color: colors.text, flex: 1 }]}>
                {`同时给按时完成同学 +${pointsRules.onTime}`}
              </Text>
              <Switch
                value={includeOnTime}
                onValueChange={(val) => {
                  triggerSelectionHaptic();
                  setIncludeOnTime(val);
                }}
                trackColor={{ false: colors.borderStrong, true: colors.actionBg }}
              />
            </View>

            {/* Count breakdown */}
            <View
              style={[
                styles.metricStrip,
                {
                  borderColor: colors.border,
                  backgroundColor: colors.surface,
                  borderRadius: radii.md,
                },
              ]}>
              <View style={styles.metricCell}>
                <Text
                  style={[
                    typography.title3,
                    { color: colors.success, fontWeight: '700', fontVariant: ['tabular-nums'] },
                  ]}>
                  {pointsCounts.excellent}
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  {`优秀 +${pointsRules.excellent}`}
                </Text>
              </View>
              <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <Text
                  style={[
                    typography.title3,
                    {
                      color: includeOnTime ? colors.text : colors.textDim,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    },
                  ]}>
                  {pointsCounts.onTime}
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  {`按时 +${pointsRules.onTime}`}
                </Text>
              </View>
              <View style={[styles.metricDivider, { backgroundColor: colors.separator }]} />
              <View style={styles.metricCell}>
                <Text
                  style={[
                    typography.title3,
                    { color: colors.danger, fontWeight: '700', fontVariant: ['tabular-nums'] },
                  ]}>
                  {pointsCounts.missing}
                </Text>
                <Text style={[typography.caption2, { color: colors.textMuted }]}>
                  {`缺交 ${pointsRules.missing}`}
                </Text>
              </View>
            </View>

            {excludedNames.length > 0 ? (
              <View style={styles.excludedBar}>
                <Text style={[typography.caption1, { color: colors.textMuted }]}>
                  {`已排除 ${excludedNames.length} 人`}
                </Text>
                <Pressable accessibilityRole="button" onPress={clearExcludedStudents}>
                  <Text style={[typography.caption1, { color: colors.accent, fontWeight: '600' }]}>
                    恢复全部
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {/* Student uncheck chips per tier */}
            {excellentStudents.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  {`优秀 +${pointsRules.excellent}（${pointsCounts.excellent}/${excellentStudents.length}）`}
                </Text>
                <View style={styles.pillWrap}>
                  {excellentStudents.map((st, idx) => {
                    const excluded = excludedSet.has(st.name);
                    return (
                      <Pressable
                        key={`ex-${st.name}-${idx}`}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: !excluded }}
                        onPress={() => toggleExcludedStudent(st.name)}
                        style={[
                          styles.studentChip,
                          {
                            backgroundColor: excluded ? colors.canvas : colors.surface,
                            borderColor: excluded ? colors.separator : colors.border,
                            borderRadius: radii.sm,
                            opacity: excluded ? 0.48 : 1,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: excluded ? colors.textDim : colors.text,
                              textDecorationLine: excluded ? 'line-through' : 'none',
                            },
                          ]}>
                          {st.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {includeOnTime && onTimeStudents.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  {`按时 +${pointsRules.onTime}（${pointsCounts.onTime}/${onTimeStudents.length}）`}
                </Text>
                <View style={styles.pillWrap}>
                  {onTimeStudents.map((st, idx) => {
                    const excluded = excludedSet.has(st.name);
                    return (
                      <Pressable
                        key={`on-${st.name}-${idx}`}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: !excluded }}
                        onPress={() => toggleExcludedStudent(st.name)}
                        style={[
                          styles.studentChip,
                          {
                            backgroundColor: excluded ? colors.canvas : colors.surface,
                            borderColor: excluded ? colors.separator : colors.border,
                            borderRadius: radii.sm,
                            opacity: excluded ? 0.48 : 1,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: excluded ? colors.textDim : colors.text,
                              textDecorationLine: excluded ? 'line-through' : 'none',
                            },
                          ]}>
                          {st.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {missingStudents.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={[typography.caption1, { color: colors.textDim, fontWeight: '600' }]}>
                  {`缺交 ${pointsRules.missing}（${pointsCounts.missing}/${missingStudents.length}）`}
                </Text>
                <View style={styles.pillWrap}>
                  {missingStudents.map((st, idx) => {
                    const excluded = excludedSet.has(st.name);
                    return (
                      <Pressable
                        key={`mi-${st.name}-${idx}`}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: !excluded }}
                        onPress={() => toggleExcludedStudent(st.name)}
                        style={[
                          styles.studentChip,
                          {
                            backgroundColor: excluded ? colors.canvas : colors.surface,
                            borderColor: excluded ? colors.separator : colors.border,
                            borderRadius: radii.sm,
                            opacity: excluded ? 0.48 : 1,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: excluded ? colors.textDim : colors.text,
                              textDecorationLine: excluded ? 'line-through' : 'none',
                            },
                          ]}>
                          {st.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            <Button
              title={
                pointsCounts.total > 0
                  ? `确认入账（共 ${pointsCounts.total} 人）`
                  : '无可入账学生'
              }
              variant="primary"
              fullWidth
              disabled={pointsCounts.total === 0}
              loading={busyProposalKey === `${activeChain.chain_id}:sync_points`}
              onPress={() => {
                void handleExecuteProposal(activeChain, 'sync_points', {
                  include_on_time: includeOnTime,
                  excellent_delta: pointsRules.excellent,
                  on_time_delta: pointsRules.onTime,
                  missing_delta: pointsRules.missing,
                  excluded_names: excludedNames,
                }).then((ok) => {
                  if (ok) setPointsSheetOpen(false);
                });
              }}
            />
          </View>
        ) : null}
      </Sheet>

      {/* Parent reminder drafts Sheet */}
      <Sheet
        visible={draftsSheetOpen}
        title="家长提醒草稿"
        onClose={() => setDraftsSheetOpen(false)}
        trailingLabel={
          activeChain && parentDraftsProposal?.status === 'pending' ? '标为已用' : undefined
        }
        trailingDisabled={
          Boolean(activeChain) && busyProposalKey === `${activeChain?.chain_id}:parent_drafts`
        }
        onTrailingPress={() => {
          if (!activeChain) return;
          void handleExecuteProposal(activeChain, 'parent_drafts').then((ok) => {
            if (ok) setDraftsSheetOpen(false);
          });
        }}>
        <View style={{ gap: spacing.sm }}>
          <View style={styles.draftNoticeRow}>
            <Pill label="仅草稿，不自动发送" tone="neutral" />
            <Text style={[typography.caption1, { color: colors.textDim, fontVariant: ['tabular-nums'] }]}>
              {`共 ${currentParentDrafts.length} 条`}
            </Text>
          </View>

          {activeChain && busyProposalKey === `${activeChain.chain_id}:parent_drafts` && currentParentDrafts.length === 0 ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={colors.textMuted} />
            </View>
          ) : currentParentDrafts.length === 0 ? (
            <EmptyState
              icon="doc.on.clipboard"
              title="暂无提醒草稿"
              message="本次作业无缺交或待订正学生。"
            />
          ) : (
            currentParentDrafts.map((draft, idx) => {
              const isCopied = copiedDraftName === draft.name;
              return (
                <Card key={`${draft.name}-${draft.kind}-${idx}`} variant="surface" padding="sm">
                  <View style={{ gap: spacing.xs }}>
                    <View style={styles.draftCardTop}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                        <Text
                          style={[
                            typography.subheadline,
                            { color: colors.text, fontWeight: '600' },
                          ]}>
                          {draft.name}
                        </Text>
                        <Pill
                          label={draft.kind === 'retry' ? '待订正' : '未交'}
                          tone={draft.kind === 'retry' ? 'warning' : 'danger'}
                        />
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`复制 ${draft.name} 的提醒草稿`}
                        onPress={() => void handleCopyDraft(draft)}
                        style={({ pressed }) => [
                          styles.copyBtn,
                          {
                            backgroundColor: isCopied
                              ? colors.successSoft
                              : pressed
                                ? colors.surfaceSoft
                                : colors.canvas,
                            borderColor: isCopied ? 'transparent' : colors.border,
                            borderRadius: radii.sm,
                          },
                        ]}>
                        <SymbolIcon
                          name={isCopied ? 'checkmark' : 'doc.on.doc'}
                          size={12}
                          color={isCopied ? colors.success : colors.text}
                          weight="semibold"
                        />
                        <Text
                          style={[
                            typography.caption1,
                            {
                              color: isCopied ? colors.success : colors.text,
                              fontWeight: '600',
                            },
                          ]}>
                          {isCopied ? '已复制' : '复制'}
                        </Text>
                      </Pressable>
                    </View>
                    <Text selectable style={[typography.footnote, { color: colors.textMuted, lineHeight: 20 }]}>
                      {draft.text}
                    </Text>
                  </View>
                </Card>
              );
            })
          )}
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  perceptionStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  filterBar: {
    flexDirection: 'row',
    padding: 3,
    gap: 3,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
  },
  centerBox: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chainChip: {
    minWidth: 152,
    maxWidth: 224,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metricStrip: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  metricDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 2,
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  weakTopicsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  weakTopicChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  alertBox: {
    padding: 10,
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  alertHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rosterSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 8,
  },
  rosterToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  rosterToggleRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tierTab: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  studentListBox: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  proposalTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  inlineToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pdfProgressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  proposalActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  bottomActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  excludedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  studentChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  draftNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  draftCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
