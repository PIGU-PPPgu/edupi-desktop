import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import { useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { previewLocalFile } from 'edupi-duplex-audio';
import {
  fetchBucketSpace,
  restoreBucketObject,
  signMaterialFile,
  trashBucketObject,
  updateBucketQuota,
  type BucketFileItem,
  type BucketFolderFilter,
  type BucketSearchHit,
  type BucketSpaceResponse,
} from '@/api';
import {
  retryOrConvertHeadlessJob,
  triggerHeadlessJob,
  useHeadlessJobs,
  type HeadlessJobView,
} from '@/api/headlessJobs';
import { downloadFileToCacheWithRefresh } from '@/components/ChatFileCard';
import { useUploadMaterialMutation } from '@/state/queries';
import { useSession } from '@/state/session';
import { useTheme } from '@/theme';
import {
  Card,
  EmptyState,
  IconButton,
  Pill,
  Screen,
  SearchField,
  SectionHeader,
  Sheet,
  SymbolIcon,
  triggerErrorHaptic,
  triggerLightHaptic,
  triggerSelectionHaptic,
  triggerSuccessHaptic,
  useToast,
} from '@/ui';
import { exportArtifactPdfAndShare } from '@/utils/artifactExport';
import {
  getFileKindVisual,
  guessMimeTypeFromName,
  normalizeFileKind,
  type GeneratedFileCardItem,
} from '@/utils/chatFileBlocks';

type CloudSpaceTabKey = BucketFolderFilter | 'headless';

const BASE_FOLDERS: readonly { key: CloudSpaceTabKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'materials', label: '资料库' },
  { key: 'deliverables', label: '成品文档' },
  { key: 'headless', label: '后台成稿' },
  { key: 'recordings', label: '录音' },
  { key: 'studios', label: '班务备份' },
  { key: 'zhixue', label: '智学网' },
  { key: 'trash', label: '回收站' },
];

const FOLDER_LABEL_MAP: Record<string, string> = {
  all: '全部',
  materials: '资料库',
  deliverables: '成品文档',
  headless: '后台成稿',
  recordings: '录音',
  studios: '班务备份',
  zhixue: '智学网',
  trash: '回收站',
  backups: '自动备份',
};

const QUOTA_OPTIONS_GB: readonly number[] = [5, 10, 20, 50];
const BYTES_PER_GB = 1024 * 1024 * 1024;
const QUICK_SEARCH_CHIPS: readonly { label: string; query: string }[] = [
  { label: '错题巩固', query: '错题' },
  { label: '教案', query: '教案' },
  { label: '期中试卷', query: '期中' },
  { label: '勾股定理', query: '勾股定理' },
  { label: '方程应用', query: '方程' },
];

function formatStorageBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < BYTES_PER_GB) {
    const mb = bytes / (1024 * 1024);
    return `${mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
  }
  const gb = bytes / BYTES_PER_GB;
  return `${Number.isInteger(gb) ? gb : gb.toFixed(2).replace(/\.?0+$/, '')} GB`;
}

function formatQuotaGb(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '10 GB';
  const gb = bytes / BYTES_PER_GB;
  return `${Math.abs(gb - Math.round(gb)) < 0.05 ? Math.round(gb) : gb.toFixed(1)} GB`;
}

function formatDateTime(raw: string | null | undefined): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    const m = String(raw).match(/^\d{4}-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    return m ? `${m[1]}-${m[2]} ${m[3]}:${m[4]}` : '';
  }
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

function formatShortDate(raw: string | null | undefined): string {
  if (!raw) return '';
  const m = String(raw).match(/^\d{4}-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}`;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatExtLabel(ext: string | null | undefined, fileName: string): string {
  const clean = String(ext || '').replace(/^\./, '').trim();
  if (clean) return clean.toUpperCase();
  const match = fileName.match(/\.([a-zA-Z0-9]{1,8})$/);
  return match ? match[1].toUpperCase() : 'FILE';
}

function formatHitScore(score: number): string {
  if (!Number.isFinite(score) || score <= 0) return '匹配';
  if (score <= 1) return `${Math.round(score * 100)}%`;
  return `${Math.round(score * 10) / 10} 分`;
}

function sanitizeCacheName(id: string, fileName: string): string {
  const cleanId = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'obj';
  const extMatch = fileName.match(/(\.[a-zA-Z0-9]{2,8})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const stem = fileName
    .replace(/(\.[a-zA-Z0-9]{2,8})$/, '')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .slice(0, 40);
  return `${stem || cleanId}_${cleanId}${ext}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitHighlightedSnippet(
  snippet: string,
  query: string,
): { text: string; hit: boolean }[] {
  const tokens = Array.from(
    new Set(
      query
        .trim()
        .split(/[\s,，、;；]+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0),
    ),
  )
    .sort((a, b) => b.length - a.length)
    .slice(0, 8);

  if (!snippet || tokens.length === 0) {
    return [{ text: snippet, hit: false }];
  }

  const lowerTokens = tokens.map((t) => t.toLowerCase());
  const pattern = tokens.map(escapeRegExp).join('|');
  const parts = snippet.split(new RegExp(`(${pattern})`, 'giu')).filter((p) => p.length > 0);
  return parts.map((part) => ({
    text: part,
    hit: lowerTokens.includes(part.toLowerCase()),
  }));
}

export default function CloudSpaceScreen() {
  const router = useRouter();
  const { workspaceId } = useSession();
  const { colors, isDark, radii, spacing, typography } = useTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const uploadMutation = useUploadMaterialMutation();
  const [uploadingFile, setUploadingFile] = useState(false);

  const [folder, setFolder] = useState<CloudSpaceTabKey>('all');
  const [headlessFilter, setHeadlessFilter] = useState<'all' | 'ready' | 'running' | 'failed'>('all');
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const headlessStore = useHeadlessJobs(workspaceId);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [onlyFormulaFiles, setOnlyFormulaFiles] = useState(false);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [quotaSheetOpen, setQuotaSheetOpen] = useState(false);
  const [savingQuotaGb, setSavingQuotaGb] = useState<number | null>(null);

  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, trimmed ? 320 : 0);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const backendFolder: BucketFolderFilter = folder === 'headless' ? 'all' : folder;

  const queryKey = useMemo(
    () => ['bucket-space', workspaceId, backendFolder, debouncedQuery] as const,
    [workspaceId, backendFolder, debouncedQuery],
  );

  const spaceQuery = useQuery({
    queryKey,
    enabled: Boolean(workspaceId),
    queryFn: () =>
      fetchBucketSpace(workspaceId!, {
        folder: backendFolder,
        q: debouncedQuery || undefined,
      }),
    staleTime: 25_000,
  });

  const filteredHeadlessJobs = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return headlessStore.jobs.filter((job) => {
      if (headlessFilter === 'ready' && job.status !== 'completed') return false;
      if (headlessFilter === 'running' && job.status !== 'queued' && job.status !== 'running') {
        return false;
      }
      if (headlessFilter === 'failed' && job.status !== 'failed') return false;
      if (q) {
        const hay = `${job.title} ${job.class_name} ${job.subject} ${job.deliverable?.preview_excerpt || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [debouncedQuery, headlessFilter, headlessStore.jobs]);

  const space = spaceQuery.data?.space ?? null;
  const folderCounts = useMemo(
    () => spaceQuery.data?.folder_counts ?? {},
    [spaceQuery.data?.folder_counts],
  );
  const files = useMemo(() => spaceQuery.data?.files ?? [], [spaceQuery.data?.files]);
  const hits = spaceQuery.data?.hits ?? null;
  const displayedFiles = useMemo(
    () => (onlyFormulaFiles ? files.filter((f) => (f.formula_count ?? 0) > 0) : files),
    [files, onlyFormulaFiles],
  );
  const displayedHits = useMemo(() => {
    if (!hits) return null;
    return onlyFormulaFiles ? hits.filter((h) => (h.formula_count ?? 0) > 0) : hits;
  }, [hits, onlyFormulaFiles]);
  const isSearchActive = debouncedQuery.length > 0 && displayedHits !== null;

  const folderTabs = useMemo(() => {
    const list = [...BASE_FOLDERS];
    if ((folderCounts.backups ?? 0) > 0) {
      list.push({ key: 'backups', label: '自动备份' });
    }
    return list;
  }, [folderCounts.backups]);

  const usageRatio = useMemo(() => {
    if (!space || !space.quota_bytes || space.quota_bytes <= 0) return 0;
    return Math.min(1, Math.max(0, space.used_bytes / space.quota_bytes));
  }, [space]);

  const usagePercentLabel = `${Math.round(usageRatio * 1000) / 10}%`;
  const currentQuotaGb = space ? Math.round(space.quota_bytes / BYTES_PER_GB) : 10;

  const handleRefresh = useCallback(() => {
    void spaceQuery.refetch();
    void headlessStore.refresh();
  }, [headlessStore, spaceQuery]);

  const handleOpenHeadlessJob = useCallback(
    async (job: HeadlessJobView, mode: 'preview' | 'print' | 'share') => {
      if (!workspaceId || busyJobId) return;
      const d = job.deliverable;
      const hasRemote = Boolean(d && (d.storage_path || d.signed_url));
      setBusyJobId(job.run_id);
      try {
        if (!hasRemote) {
          const mdBody = (d?.preview_excerpt || '').trim();
          if (!mdBody) {
            showToast('该草稿暂无可导出摘要，可点「排 PDF」正式生成', 'info');
            return;
          }
          await exportArtifactPdfAndShare({
            title: job.title,
            subtitle: [job.class_name, job.subject].filter(Boolean).join(' · ') || '后台成稿摘要',
            markdown: mdBody,
          });
          triggerSuccessHaptic();
          return;
        }
        const fileItem: GeneratedFileCardItem = {
          id: d!.artifact_id || job.run_id,
          file_kind: d!.format === 'docx' ? 'word' : d!.format === 'pdf' ? 'pdf' : 'other',
          mime_type:
            d!.mime_type ||
            (d!.format === 'docx'
              ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
              : 'application/pdf'),
          title: d!.title || job.title,
          file_name: d!.file_name || 'document.pdf',
          storage_path: d!.storage_path || '',
          signed_url: d!.signed_url || '',
          size_bytes: d!.size_bytes || 0,
        };
        const { localUri } = await downloadFileToCacheWithRefresh(fileItem, workspaceId);
        if (mode === 'print') {
          await Print.printAsync({ uri: localUri });
        } else if (mode === 'share') {
          await Sharing.shareAsync(localUri);
        } else {
          await previewLocalFile(localUri);
        }
        triggerSuccessHaptic();
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '打开后台成稿失败，请稍后重试', 'error');
      } finally {
        setBusyJobId(null);
      }
    },
    [busyJobId, showToast, workspaceId],
  );

  const handleRetryOrConvertJob = useCallback(
    async (job: HeadlessJobView, targetFormat?: 'latex_pdf' | 'word_docx' | null) => {
      if (!workspaceId || busyJobId) return;
      setBusyJobId(job.run_id);
      try {
        if (job.capability_id.startsWith('auto:') && targetFormat) {
          const cleanTitle =
            job.title
              .replace(/^(?:自动备好：|课后分层作业草稿：|成绩讲评提纲草稿：|材料收齐提醒草稿：)/u, '')
              .trim() || job.title;
          await triggerHeadlessJob({
            workspaceId,
            jobKind:
              job.job_kind === 'classroom_recording_reviewed'
                ? 'layered_homework'
                : job.job_kind === 'score_sheet_committed'
                  ? 'lecture_plan'
                  : 'generate_doc',
            title: cleanTitle,
            className: job.class_name || undefined,
            subject: job.subject || undefined,
            format: targetFormat,
            prompt: [
              `请将后台自动草稿正式排版为${targetFormat === 'word_docx' ? '可编辑 Word' : '印刷 PDF'}：${cleanTitle}`,
              job.deliverable?.preview_excerpt ? `草稿要点：\n${job.deliverable.preview_excerpt}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
          });
        } else {
          await retryOrConvertHeadlessJob({
            workspaceId,
            runId: job.run_id,
            targetFormat: targetFormat ?? null,
          });
        }
        triggerSuccessHaptic();
        showToast(
          targetFormat === 'word_docx'
            ? '已提交转为 Word，完成后即可预览转发'
            : targetFormat === 'latex_pdf'
              ? '已提交转为 PDF，完成后可直接打印'
              : '已重新提交后台生成',
          'success',
        );
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '提交任务失败，请稍后重试', 'error');
      } finally {
        setBusyJobId(null);
      }
    },
    [busyJobId, showToast, workspaceId],
  );

  const handlePreviewObject = useCallback(
    async (item: {
      object_id: string;
      file_name: string;
      storage_key: string;
      mime_type: string;
      signed_url?: string | null;
    }) => {
      if (previewingId || mutatingId) return;
      triggerLightHaptic();
      setPreviewingId(item.object_id);
      try {
        const dest = new ExpoFile(
          Paths.cache,
          sanitizeCacheName(item.object_id, item.file_name),
        );
        const tryDownload = async (url: string): Promise<ExpoFile> => {
          const downloaded = await ExpoFile.downloadFileAsync(url, dest, { idempotent: true });
          if (!downloaded.exists || downloaded.size <= 0) {
            throw new Error('下载内容为空');
          }
          return downloaded;
        };

        let localUri = '';
        if (item.signed_url) {
          try {
            const downloaded = await tryDownload(item.signed_url);
            localUri = downloaded.uri;
          } catch {
            // Signed URL may have expired; retry with fresh signed URL below
          }
        }
        if (!localUri && workspaceId && item.storage_key) {
          const signed = await signMaterialFile(workspaceId, item.storage_key);
          if (signed?.signed_url) {
            const downloaded = await tryDownload(signed.signed_url);
            localUri = downloaded.uri;
          }
        }
        if (!localUri) {
          throw new Error('文件下载链接暂不可用，请下拉刷新重试');
        }

        let opened = false;
        try {
          triggerSuccessHaptic();
          opened = await previewLocalFile(localUri, item.file_name);
        } catch {
          opened = false;
        }
        if (opened) return;

        const kind = normalizeFileKind(undefined, item.file_name, item.mime_type);
        const visual = getFileKindVisual(kind);
        const mimeType = item.mime_type || guessMimeTypeFromName(item.file_name, kind);
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(localUri, {
            mimeType,
            UTI: visual.uti,
            dialogTitle: item.file_name,
          });
          return;
        }
        showToast('已下载到本地缓存', 'info');
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '预览文件失败', 'error');
      } finally {
        setPreviewingId(null);
      }
    },
    [mutatingId, previewingId, showToast, workspaceId],
  );

  const handleTrashFile = useCallback(
    async (file: BucketFileItem) => {
      if (!workspaceId || mutatingId) return;
      triggerLightHaptic();
      setMutatingId(file.object_id);
      try {
        const res = await trashBucketObject(workspaceId, file.object_id);
        queryClient.setQueryData<BucketSpaceResponse | undefined>(queryKey, (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            space: res.space ?? prev.space,
            files: prev.files.filter((f) => f.object_id !== file.object_id),
          };
        });
        void queryClient.invalidateQueries({ queryKey: ['bucket-space', workspaceId] });
        triggerSuccessHaptic();
        showToast('已移入回收站', 'success');
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '移入回收站失败', 'error');
      } finally {
        setMutatingId(null);
      }
    },
    [mutatingId, queryClient, queryKey, showToast, workspaceId],
  );

  const handleRestoreFile = useCallback(
    async (file: BucketFileItem) => {
      if (!workspaceId || mutatingId) return;
      triggerLightHaptic();
      setMutatingId(file.object_id);
      try {
        const res = await restoreBucketObject(workspaceId, file.object_id);
        queryClient.setQueryData<BucketSpaceResponse | undefined>(queryKey, (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            space: res.space ?? prev.space,
            files: prev.files.filter((f) => f.object_id !== file.object_id),
          };
        });
        void queryClient.invalidateQueries({ queryKey: ['bucket-space', workspaceId] });
        triggerSuccessHaptic();
        showToast('已恢复文件', 'success');
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '恢复文件失败', 'error');
      } finally {
        setMutatingId(null);
      }
    },
    [mutatingId, queryClient, queryKey, showToast, workspaceId],
  );

  const handleSelectQuota = useCallback(
    async (quotaGb: number) => {
      if (!workspaceId || savingQuotaGb !== null) return;
      triggerLightHaptic();
      setSavingQuotaGb(quotaGb);
      try {
        const res = await updateBucketQuota(workspaceId, quotaGb);
        queryClient.setQueryData<BucketSpaceResponse | undefined>(queryKey, (prev) => {
          if (!prev) return prev;
          return { ...prev, space: res.space };
        });
        void queryClient.invalidateQueries({ queryKey: ['bucket-space', workspaceId] });
        triggerSuccessHaptic();
        showToast(`空间配额已调整为 ${quotaGb} GB`, 'success');
        setQuotaSheetOpen(false);
      } catch (err) {
        triggerErrorHaptic();
        showToast(err instanceof Error ? err.message : '调整配额失败', 'error');
      } finally {
        setSavingQuotaGb(null);
      }
    },
    [queryClient, queryKey, savingQuotaGb, showToast, workspaceId],
  );

  const eyebrowText = space
    ? `${space.space_id} · ${space.region || 'ap-shanghai'}`
    : 'ap-shanghai';

  const renderSearchHit = (hit: BucketSearchHit) => {
    const busy = previewingId === hit.object_id;
    const extLabel = formatExtLabel(hit.ext, hit.file_name);
    const segments = splitHighlightedSnippet(hit.matched_snippet, debouncedQuery);
    const folderLabel = FOLDER_LABEL_MAP[hit.folder] ?? hit.folder;

    return (
      <Card
        key={hit.object_id}
        variant="surface"
        padding="sm"
        onPress={() => void handlePreviewObject(hit)}
        accessibilityLabel={`预览 ${hit.title || hit.file_name}`}>
        <View style={{ gap: 6 }}>
          <View style={styles.hitTopRow}>
            <Text
              numberOfLines={1}
              style={[typography.subheadline, { color: colors.text, fontWeight: '600', flex: 1 }]}>
              {hit.title || hit.file_name}
            </Text>
            {busy ? (
              <ActivityIndicator size="small" color={colors.textMuted} />
            ) : (
              <Pill label={formatHitScore(hit.score)} tone="accent" />
            )}
          </View>

          <Text
            numberOfLines={1}
            style={[
              typography.caption1,
              { color: colors.textDim, fontVariant: ['tabular-nums'] },
            ]}>
            {[
              folderLabel,
              extLabel,
              formatStorageBytes(hit.size_bytes),
              formatShortDate(hit.updated_at),
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>

          {hit.formula_count > 0 || hit.tags.length > 0 ? (
            <View style={styles.tagWrap}>
              {hit.formula_count > 0 ? (
                <Pill label={`${hit.formula_count} 公式`} tone="neutral" icon="function" />
              ) : null}
              {hit.tags.slice(0, 4).map((tag, idx) => (
                <Pill key={`${tag}-${idx}`} label={tag} tone="neutral" />
              ))}
            </View>
          ) : null}

          {hit.matched_snippet ? (
            <Text
              numberOfLines={3}
              style={[typography.footnote, { color: colors.textMuted, lineHeight: 19 }]}>
              {segments.map((seg, idx) =>
                seg.hit ? (
                  <Text
                    key={idx}
                    style={{
                      backgroundColor: colors.accentSoft,
                      color: colors.text,
                      fontWeight: '600',
                    }}>
                    {seg.text}
                  </Text>
                ) : (
                  <React.Fragment key={idx}>{seg.text}</React.Fragment>
                ),
              )}
            </Text>
          ) : null}
        </View>
      </Card>
    );
  };

  const renderFileRow = (file: BucketFileItem, idx: number) => {
    const isPreviewing = previewingId === file.object_id;
    const isMutating = mutatingId === file.object_id;
    const isTrashed = folder === 'trash' || file.status === 'trashed';
    const extLabel = formatExtLabel(file.ext, file.file_name);
    const kind = normalizeFileKind(undefined, file.file_name, file.mime_type);
    const visual = getFileKindVisual(kind);

    return (
      <View
        key={file.object_id}
        style={[
          styles.fileRowWrap,
          idx > 0
            ? {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.separator,
              }
            : undefined,
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`预览 ${file.title || file.file_name}`}
          disabled={isPreviewing || isMutating}
          onPress={() => void handlePreviewObject(file)}
          style={({ pressed }) => [
            styles.fileRowMain,
            { opacity: pressed ? 0.65 : 1 },
          ]}>
          <View
            style={[
              styles.extBadge,
              {
                backgroundColor: isDark ? visual.bgDark : visual.bgLight,
                borderRadius: radii.sm,
              },
            ]}>
            {isPreviewing ? (
              <ActivityIndicator size="small" color={visual.color} />
            ) : (
              <Text
                numberOfLines={1}
                style={[styles.extBadgeText, { color: visual.color }]}>
                {extLabel.slice(0, 4)}
              </Text>
            )}
          </View>

          <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              style={[typography.subheadline, { color: colors.text, fontWeight: '600' }]}>
              {file.title || file.file_name}
            </Text>
            <Text
              numberOfLines={1}
              style={[
                typography.caption1,
                { color: colors.textMuted, fontVariant: ['tabular-nums'] },
              ]}>
              {[
                extLabel,
                formatStorageBytes(file.size_bytes),
                typeof file.page_count === 'number' && file.page_count > 0
                  ? `${file.page_count} 页`
                  : '',
                formatShortDate(isTrashed ? file.trashed_at || file.updated_at : file.updated_at),
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {file.formula_count > 0 || file.is_duplicate || (file.tags_json?.length ?? 0) > 0 ? (
              <View style={styles.tagWrap}>
                {file.formula_count > 0 ? (
                  <Pill label={`${file.formula_count} 公式`} tone="neutral" />
                ) : null}
                {file.is_duplicate ? <Pill label="重复文件" tone="warning" /> : null}
                {(file.tags_json ?? []).slice(0, 3).map((tag, tIdx) => (
                  <Pill key={`${tag}-${tIdx}`} label={tag} tone="neutral" />
                ))}
              </View>
            ) : null}
          </View>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isTrashed ? `恢复 ${file.file_name}` : `移入回收站 ${file.file_name}`}
          disabled={isMutating || isPreviewing}
          hitSlop={6}
          onPress={() => void (isTrashed ? handleRestoreFile(file) : handleTrashFile(file))}
          style={({ pressed }) => [
            styles.rowActionBtn,
            {
              backgroundColor: pressed ? colors.surfaceSoft : colors.canvas,
              borderColor: colors.border,
              borderRadius: radii.sm,
              opacity: isMutating ? 0.5 : 1,
            },
          ]}>
          {isMutating ? (
            <ActivityIndicator size="small" color={colors.textMuted} />
          ) : isTrashed ? (
            <Text style={[typography.caption1, { color: colors.text, fontWeight: '600' }]}>
              恢复
            </Text>
          ) : (
            <SymbolIcon name="trash" size={13} color={colors.textMuted} weight="medium" />
          )}
        </Pressable>
      </View>
    );
  };

  return (
    <Screen
      title="云空间"
      eyebrow={eyebrowText}
      background="plain"
      refreshing={spaceQuery.isRefetching}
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
        <IconButton
          icon="plus"
          accessibilityLabel="上传教学材料到云空间"
          variant="accent"
          size={34}
          disabled={uploadingFile}
          onPress={() => {
            if (!workspaceId || uploadingFile) return;
            triggerLightHaptic();
            void (async () => {
              setUploadingFile(true);
              try {
                const picked = await DocumentPicker.getDocumentAsync({
                  copyToCacheDirectory: true,
                  multiple: false,
                });
                if (picked.canceled || !picked.assets?.[0]) return;
                const asset = picked.assets[0];
                const fileName = asset.name || `material_${Date.now()}.pdf`;
                await uploadMutation.mutateAsync({
                  title: fileName.replace(/\.[^.]+$/u, ''),
                  fileName,
                  contentType: asset.mimeType || guessMimeTypeFromName(fileName, normalizeFileKind(undefined, fileName)),
                  fileUri: asset.uri,
                  kind: 'lesson_note',
                  subject: null,
                });
                void queryClient.invalidateQueries({ queryKey: ['bucket-space', workspaceId] });
                triggerSuccessHaptic();
                showToast(`已上传「${fileName}」到云空间`, 'success');
              } catch (err) {
                triggerErrorHaptic();
                showToast(err instanceof Error ? err.message : '上传材料失败，请稍后重试', 'error');
              } finally {
                setUploadingFile(false);
              }
            })();
          }}
        />
      }>
      <View style={{ gap: spacing.md }}>
        {/* Quota & health card */}
        {space ? (
          <Card variant="surface" padding="md">
            <View style={{ gap: spacing.sm }}>
              <View style={styles.quotaTopRow}>
                <Text
                  style={[
                    typography.subheadline,
                    { color: colors.text, fontWeight: '600', fontVariant: ['tabular-nums'] },
                  ]}>
                  {`已用 ${formatStorageBytes(space.used_bytes)} / ${formatQuotaGb(space.quota_bytes)}`}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="调整空间配额"
                  onPress={() => {
                    triggerLightHaptic();
                    setQuotaSheetOpen(true);
                  }}
                  style={({ pressed }) => [
                    styles.quotaPill,
                    {
                      backgroundColor: pressed ? colors.surfaceSoft : colors.canvas,
                      borderColor: colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption1,
                      { color: colors.textMuted, fontWeight: '500', fontVariant: ['tabular-nums'] },
                    ]}>
                    {`${formatQuotaGb(space.quota_bytes)} · 调整`}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.progressRow}>
                <View
                  style={[
                    styles.progressTrack,
                    { backgroundColor: colors.surfaceSoft, borderRadius: radii.pill },
                  ]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.max(usageRatio > 0 ? 2 : 0, Math.round(usageRatio * 100))}%`,
                        borderRadius: radii.pill,
                        backgroundColor:
                          usageRatio >= 0.9
                            ? colors.danger
                            : usageRatio >= 0.75
                              ? colors.warning
                              : colors.actionBg,
                      },
                    ]}
                  />
                </View>
                <Text
                  style={[
                    typography.caption2,
                    { color: colors.textDim, fontVariant: ['tabular-nums'], minWidth: 38, textAlign: 'right' },
                  ]}>
                  {usagePercentLabel}
                </Text>
              </View>

              <Text
                style={[
                  typography.caption1,
                  { color: colors.textMuted, fontVariant: ['tabular-nums'] },
                ]}>
                {[
                  `有效文件 ${space.active_file_count}`,
                  `去重节省 ${formatStorageBytes(space.dedupe_saved_bytes)}`,
                  `回收站 ${space.trashed_file_count}`,
                  space.duplicate_file_count > 0 ? `重复 ${space.duplicate_file_count}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>

              {space.last_backup_at ? (
                <View style={[styles.backupRow, { borderTopColor: colors.separator }]}>
                  <SymbolIcon
                    name="checkmark.shield"
                    size={12}
                    color={colors.textDim}
                    weight="medium"
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      typography.caption1,
                      { color: colors.textDim, fontVariant: ['tabular-nums'], flex: 1 },
                    ]}>
                    {`最近数据库备份 ${formatDateTime(space.last_backup_at)}${
                      space.last_backup_bytes
                        ? ` · ${formatStorageBytes(space.last_backup_bytes)}`
                        : ''
                    }`}
                  </Text>
                </View>
              ) : null}
            </View>
          </Card>
        ) : null}

        {/* Full-text & formula search bar */}
        <SearchField
          value={searchInput}
          onChangeText={setSearchInput}
          placeholder="搜题目、知识点、公式或文件名"
        />

        {/* M137: Quick BM25 synonym search chips + Formula-only filter */}
        {folder !== 'headless' ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: onlyFormulaFiles }}
              onPress={() => {
                triggerSelectionHaptic();
                setOnlyFormulaFiles((v) => !v);
              }}
              style={[
                styles.quickChip,
                {
                  backgroundColor: onlyFormulaFiles ? colors.accentSoft : colors.surfaceSoft,
                  borderColor: onlyFormulaFiles ? colors.accent : colors.border,
                  borderRadius: radii.pill,
                },
              ]}>
              <SymbolIcon
                name="function"
                size={11}
                color={onlyFormulaFiles ? colors.accent : colors.textMuted}
              />
              <Text
                style={[
                  typography.caption2,
                  {
                    color: onlyFormulaFiles ? colors.accent : colors.textMuted,
                    fontWeight: onlyFormulaFiles ? '700' : '500',
                  },
                ]}>
                含公式文档
              </Text>
            </Pressable>
            {QUICK_SEARCH_CHIPS.map((chip) => {
              const active = searchInput.trim() === chip.query;
              return (
                <Pressable
                  key={chip.query}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    triggerSelectionHaptic();
                    if (active) {
                      setSearchInput('');
                      setDebouncedQuery('');
                    } else {
                      setSearchInput(chip.query);
                      setDebouncedQuery(chip.query);
                    }
                  }}
                  style={[
                    styles.quickChip,
                    {
                      backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                      borderColor: active ? colors.accent : colors.border,
                      borderRadius: radii.pill,
                    },
                  ]}>
                  <Text
                    style={[
                      typography.caption2,
                      {
                        color: active ? colors.accent : colors.textMuted,
                        fontWeight: active ? '700' : '500',
                      },
                    ]}>
                    {chip.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {/* Horizontal folder filter pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6 }}>
          {folderTabs.map((tab) => {
            const selected = folder === tab.key;
            const count =
              tab.key === 'all'
                ? (folderCounts.all ?? space?.active_file_count ?? 0)
                : tab.key === 'headless'
                  ? headlessStore.jobs.length
                  : tab.key === 'trash'
                    ? (folderCounts.trash ?? space?.trashed_file_count ?? 0)
                    : (folderCounts[tab.key] ?? 0);
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => {
                  triggerSelectionHaptic();
                  setFolder(tab.key);
                  if (tab.key === 'headless') {
                    void headlessStore.refresh();
                  }
                }}
                style={[
                  styles.folderChip,
                  {
                    backgroundColor: selected ? colors.surface : colors.surfaceSoft,
                    borderColor: selected ? colors.borderStrong : colors.border,
                    borderRadius: radii.pill,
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
                  {`${tab.label} ${count}`}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Main body */}
        {folder === 'headless' ? (
          <View style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  { key: 'all', label: `全部 ${headlessStore.jobs.length}` },
                  {
                    key: 'ready',
                    label: `已备好 ${headlessStore.jobs.filter((j) => j.status === 'completed').length}`,
                  },
                  {
                    key: 'running',
                    label: `进行中 ${headlessStore.jobs.filter((j) => j.status === 'queued' || j.status === 'running').length}`,
                  },
                  {
                    key: 'failed',
                    label: `失败 ${headlessStore.jobs.filter((j) => j.status === 'failed').length}`,
                  },
                ] as const
              ).map((opt) => {
                const active = headlessFilter === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    accessibilityRole="button"
                    onPress={() => {
                      triggerSelectionHaptic();
                      setHeadlessFilter(opt.key);
                    }}
                    style={[
                      styles.folderChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.surfaceSoft,
                        borderColor: active ? colors.accent : colors.border,
                        borderRadius: radii.pill,
                      },
                    ]}>
                    <Text
                      style={[
                        typography.caption2,
                        { color: active ? colors.accent : colors.textMuted, fontWeight: active ? '700' : '500' },
                      ]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {filteredHeadlessJobs.length === 0 ? (
              <EmptyState
                icon="doc.richtext"
                title="暂无后台成稿记录"
                message="在搜题组卷、课表备课或课堂复盘里点击一键生成后，成稿与自动草稿都会集中保存在这里，支持随时预览、重试或 PDF/Word 互转。"
              />
            ) : (
              <View style={{ gap: spacing.xs }}>
                {filteredHeadlessJobs.map((job) => {
                  const isRunning = job.status === 'queued' || job.status === 'running';
                  const isFailed = job.status === 'failed';
                  const hasRemote = Boolean(
                    job.deliverable && (job.deliverable.storage_path || job.deliverable.signed_url),
                  );
                  const isAutoDraft =
                    job.status === 'completed' &&
                    (job.capability_id.startsWith('auto:') || !hasRemote);
                  const isBusy = busyJobId === job.run_id;
                  const fmtBadge =
                    job.deliverable?.format === 'docx'
                      ? 'WORD'
                      : job.deliverable?.format === 'pdf'
                        ? 'PDF'
                        : '草稿';
                  return (
                    <Card key={job.run_id} variant="surface" padding="sm">
                      <View style={{ gap: 8 }}>
                        <View style={styles.hitTopRow}>
                          <Text
                            numberOfLines={1}
                            style={[typography.subheadline, { color: colors.text, fontWeight: '600', flex: 1 }]}>
                            {job.title}
                          </Text>
                          <Pill
                            label={
                              job.offlineQueued
                                ? '弱网待发'
                                : isRunning
                                  ? '生成中'
                                  : isFailed
                                    ? '失败'
                                    : isAutoDraft
                                      ? '自动草稿'
                                      : fmtBadge
                            }
                            tone={
                              job.offlineQueued
                                ? 'warning'
                                : isFailed
                                  ? 'danger'
                                  : isRunning
                                    ? 'accent'
                                    : isAutoDraft
                                      ? 'neutral'
                                      : 'success'
                            }
                            size="sm"
                          />
                        </View>
                        <Text style={[typography.caption2, { color: colors.textDim }]}>
                          {[
                            job.class_name,
                            job.subject,
                            job.deliverable?.size_bytes
                              ? formatStorageBytes(job.deliverable.size_bytes)
                              : '',
                            formatDateTime(job.updated_at),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                        {isFailed ? (
                          <Text style={[typography.caption2, { color: colors.danger }]}>
                            {job.error_message || '云端排版服务波动，可一键重新生成'}
                          </Text>
                        ) : job.deliverable?.preview_excerpt ? (
                          <Text
                            numberOfLines={2}
                            style={[typography.caption2, { color: colors.textMuted, lineHeight: 17 }]}>
                            {job.deliverable.preview_excerpt}
                          </Text>
                        ) : null}
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {job.offlineQueued ? (
                            <Text style={[typography.caption2, { color: colors.warning, fontWeight: '600' }]}>
                              已暂存本地队列，联网后自动提交云端生成
                            </Text>
                          ) : isRunning ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <ActivityIndicator size="small" color={colors.accent} />
                              <Text style={[typography.caption2, { color: colors.textMuted }]}>
                                后台排队生成中…
                              </Text>
                            </View>
                          ) : isFailed ? (
                            <Pressable
                              disabled={isBusy}
                              onPress={() => void handleRetryOrConvertJob(job, null)}
                              style={[
                                styles.folderChip,
                                {
                                  backgroundColor: colors.accentSoft,
                                  borderColor: colors.accent,
                                  borderRadius: radii.sm,
                                },
                              ]}>
                              <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                                {isBusy ? '提交中…' : '重新生成'}
                              </Text>
                            </Pressable>
                          ) : isAutoDraft ? (
                            <>
                              <Pressable
                                disabled={isBusy}
                                onPress={() => void handleRetryOrConvertJob(job, 'latex_pdf')}
                                style={[
                                  styles.folderChip,
                                  {
                                    backgroundColor: colors.accentSoft,
                                    borderColor: colors.accent,
                                    borderRadius: radii.sm,
                                  },
                                ]}>
                                <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                                  {isBusy ? '提交中…' : '排 PDF'}
                                </Text>
                              </Pressable>
                              <Pressable
                                disabled={isBusy}
                                onPress={() => void handleRetryOrConvertJob(job, 'word_docx')}
                                style={[
                                  styles.folderChip,
                                  {
                                    backgroundColor: colors.surfaceSoft,
                                    borderColor: colors.border,
                                    borderRadius: radii.sm,
                                  },
                                ]}>
                                <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                                  排 Word
                                </Text>
                              </Pressable>
                              <Pressable
                                disabled={isBusy}
                                onPress={() => void handleOpenHeadlessJob(job, 'share')}
                                style={[
                                  styles.folderChip,
                                  {
                                    backgroundColor: colors.surfaceSoft,
                                    borderColor: colors.border,
                                    borderRadius: radii.sm,
                                  },
                                ]}>
                                <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                                  导出摘要
                                </Text>
                              </Pressable>
                            </>
                          ) : (
                            <>
                              <Pressable
                                disabled={isBusy}
                                onPress={() => void handleOpenHeadlessJob(job, 'preview')}
                                style={[
                                  styles.folderChip,
                                  {
                                    backgroundColor: colors.accentSoft,
                                    borderColor: colors.accent,
                                    borderRadius: radii.sm,
                                  },
                                ]}>
                                <Text style={[typography.caption2, { color: colors.accent, fontWeight: '700' }]}>
                                  {isBusy ? '加载中…' : '预览'}
                                </Text>
                              </Pressable>
                              {job.deliverable?.format === 'pdf' ? (
                                <Pressable
                                  disabled={isBusy}
                                  onPress={() => void handleOpenHeadlessJob(job, 'print')}
                                  style={[
                                    styles.folderChip,
                                    {
                                      backgroundColor: colors.surfaceSoft,
                                      borderColor: colors.border,
                                      borderRadius: radii.sm,
                                    },
                                  ]}>
                                  <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                                    打印
                                  </Text>
                                </Pressable>
                              ) : null}
                              {job.deliverable?.format === 'pdf' || job.deliverable?.format === 'docx' ? (
                                <Pressable
                                  disabled={isBusy}
                                  onPress={() =>
                                    void handleRetryOrConvertJob(
                                      job,
                                      job.deliverable?.format === 'pdf' ? 'word_docx' : 'latex_pdf',
                                    )
                                  }
                                  style={[
                                    styles.folderChip,
                                    {
                                      backgroundColor: colors.surfaceSoft,
                                      borderColor: colors.border,
                                      borderRadius: radii.sm,
                                    },
                                  ]}>
                                  <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                                    {job.deliverable?.format === 'pdf' ? '转 Word' : '转 PDF'}
                                  </Text>
                                </Pressable>
                              ) : null}
                              <Pressable
                                disabled={isBusy}
                                onPress={() => void handleOpenHeadlessJob(job, 'share')}
                                style={[
                                  styles.folderChip,
                                  {
                                    backgroundColor: colors.surfaceSoft,
                                    borderColor: colors.border,
                                    borderRadius: radii.sm,
                                  },
                                ]}>
                                <Text style={[typography.caption2, { color: colors.text, fontWeight: '600' }]}>
                                  转发
                                </Text>
                              </Pressable>
                            </>
                          )}
                        </View>
                      </View>
                    </Card>
                  );
                })}
              </View>
            )}
          </View>
        ) : spaceQuery.isLoading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        ) : spaceQuery.isError ? (
          <EmptyState
            icon="exclamationmark.triangle"
            title="加载失败"
            message={
              spaceQuery.error instanceof Error ? spaceQuery.error.message : '请下拉刷新重试'
            }
            actionLabel="重试"
            onAction={handleRefresh}
          />
        ) : isSearchActive ? (
          <View style={{ gap: spacing.xs }}>
            <SectionHeader
              title={`检索结果（${displayedHits.length}${onlyFormulaFiles ? ' · 含公式' : ''}）`}
              actionLabel="清除"
              onAction={() => {
                setSearchInput('');
                setDebouncedQuery('');
                setOnlyFormulaFiles(false);
              }}
            />
            {displayedHits.length === 0 ? (
              <EmptyState
                icon="magnifyingglass"
                title={onlyFormulaFiles ? '未找到含公式的匹配文件' : '未找到匹配文件'}
                message={
                  onlyFormulaFiles
                    ? '当前已开启「含公式文档」筛选，可关闭筛选查看全部匹配结果。'
                    : '可更换题目关键词、公式片段或切换到「全部」目录。'
                }
                actionLabel={onlyFormulaFiles ? '显示全部结果' : undefined}
                onAction={onlyFormulaFiles ? () => setOnlyFormulaFiles(false) : undefined}
              />
            ) : (
              <View style={{ gap: spacing.xs }}>{displayedHits.map(renderSearchHit)}</View>
            )}
          </View>
        ) : displayedFiles.length === 0 ? (
          <EmptyState
            icon={folder === 'trash' ? 'trash' : onlyFormulaFiles ? 'function' : 'folder'}
            title={
              folder === 'trash'
                ? '回收站为空'
                : onlyFormulaFiles
                  ? '当前目录暂无含公式文档'
                  : '当前目录暂无文件'
            }
            message={
              folder === 'trash'
                ? '移入回收站的文件会保留在这里，可随时恢复。'
                : onlyFormulaFiles
                  ? '已筛选公式密集文档，关闭筛选可浏览该目录全部资料。'
                  : '上传或生成文档后会自动归档并建立全文检索索引。'
            }
            actionLabel={onlyFormulaFiles ? '显示全部文件' : undefined}
            onAction={onlyFormulaFiles ? () => setOnlyFormulaFiles(false) : undefined}
          />
        ) : (
          <View style={{ gap: spacing.xs }}>
            <SectionHeader
              title={`${FOLDER_LABEL_MAP[folder] ?? '文件'}（${displayedFiles.length}${onlyFormulaFiles ? ' · 含公式' : ''}）`}
            />
            <Card variant="surface" padding="none">
              {displayedFiles.map(renderFileRow)}
            </Card>
          </View>
        )}
      </View>

      {/* Quota adjustment Sheet */}
      <Sheet
        visible={quotaSheetOpen}
        title="调整空间配额"
        onClose={() => setQuotaSheetOpen(false)}>
        <View style={{ gap: spacing.sm }}>
          <Text style={[typography.footnote, { color: colors.textMuted }]}>
            选择当前工作区的云空间配额上限。
          </Text>
          <Card variant="surface" padding="none">
            {QUOTA_OPTIONS_GB.map((gb, idx) => {
              const active = currentQuotaGb === gb;
              const saving = savingQuotaGb === gb;
              return (
                <Pressable
                  key={gb}
                  accessibilityRole="button"
                  disabled={savingQuotaGb !== null}
                  onPress={() => void handleSelectQuota(gb)}
                  style={({ pressed }) => [
                    styles.quotaOptionRow,
                    idx > 0
                      ? {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: colors.separator,
                        }
                      : undefined,
                    { backgroundColor: pressed ? colors.surfaceSoft : 'transparent' },
                  ]}>
                  <Text
                    style={[
                      typography.body,
                      {
                        color: colors.text,
                        fontWeight: active ? '600' : '400',
                        fontVariant: ['tabular-nums'],
                      },
                    ]}>
                    {`${gb} GB`}
                  </Text>
                  {saving ? (
                    <ActivityIndicator size="small" color={colors.textMuted} />
                  ) : active ? (
                    <SymbolIcon name="checkmark" size={14} color={colors.accent} weight="semibold" />
                  ) : null}
                </Pressable>
              );
            })}
          </Card>
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  quotaTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  quotaPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressTrack: {
    flex: 1,
    height: 6,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  backupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  folderChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  centerBox: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hitTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 1,
  },
  fileRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  fileRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  extBadge: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  extBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  rowActionBtn: {
    minWidth: 34,
    height: 32,
    paddingHorizontal: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  quotaOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
});
