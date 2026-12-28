// Unified Local-First Offline Write Outbox (M44 + M45)
// - Persists pending EduPi mutations (tasks, student observations, memories, materials,
//   walkie-talkie voice notes, and post-class classroom recordings) in app Document storage.
// - Survives app restarts, elevator/playground dead zones, and weak campus Wi-Fi.
// - Auto-replays idempotently on foreground / connectivity recovery without losing teacher captures.

import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import {
  applyWeeklyDigestTasksApi,
  commitBatchHomeroomIntakeApi,
  createStudentEvent,
  createTask,
  getSupabaseClient,
  moveTaskStage,
  mutateClassroomPoints,
  mutateNoticeCollectionApi,
  recordParentTalkLogApi,
  resolveCorrectionLedgerApi,
  toggleClassroomDuty,
  updateTaskFields,
  uploadAndIntakeMaterial,
  upsertMemory,
  type BatchIntakeDraftItem,
  type TaskStage,
} from '@/api';
import { readRecordingUriAsBase64 } from '@/utils/audioPlayback';
import {
  classifyOutboxReplayFailure,
  filterOutboxByWorkspace,
  OUTBOX_MAX_ITEMS,
  upsertOutboxItem,
} from '@/utils/offlineOutboxLogic';
import { sendWalkieTalkieCommand } from '@/utils/voiceCommandApi';

export {
  formatOutboxItemCopyText,
  isLikelyNetworkErrorMessage,
} from '@/utils/offlineOutboxLogic';

const OUTBOX_FILE_NAME = 'edupi-offline-outbox-v1.json';
const OUTBOX_MEDIA_DIR = 'edupi-outbox-media';
const MAX_OUTBOX_ITEMS = OUTBOX_MAX_ITEMS;

export interface ClassroomStageSnapshot {
  id: string;
  title: string;
  plannedMinutes: number;
  actualSeconds: number;
  startedAtSec?: number;
}

export interface ClassroomAcousticSummary {
  durationSec: number;
  teacherSpeakPct: number;
  studentTurnPct: number;
  choralOrDiscussPct: number;
  silenceThinkPct: number;
  waitTimeCount: number;
  longestTeacherMonologueSec: number;
  fakeQuestionCount: number;
  realQuestionCount: number;
  timelineBins: {
    minute: number;
    energyDb: number;
    participationScore: number;
    mode: 'teacher' | 'student' | 'discuss' | 'silence';
  }[];
}

export interface ClassroomBoardSnap {
  id: string;
  timestampSec: number;
  localUri: string;
  note?: string;
}

export type OfflineOutboxAction =
  | {
      id: string;
      workspaceId: string;
      kind: 'create_task';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        title: string;
        dueDate?: string | null;
        note?: string | null;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'move_task_stage';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        taskId: string;
        toStage: TaskStage;
        expectedRevision: number;
        note?: string | null;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'create_student_event';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        studentIds: string[];
        kind: 'learning' | 'interaction';
        summary: string;
        topic?: string | null;
        observedOn?: string | null;
        className?: string | null;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'upsert_memory';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        memoryId?: string;
        category: string;
        content: string;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'upload_material';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        title: string;
        fileName: string;
        contentType: string;
        fileUri: string;
        kind?: string;
        subject?: string | null;
        classId?: string | null;
        note?: string | null;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'walkie_voice';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        audioUri: string;
        screenContext: string;
        wslhClassId?: string | null;
        wslhClassName?: string | null;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'classroom_review_upload';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        localSessionId?: string;
        sessionTitle: string;
        subject?: string;
        className?: string;
        audioUris: string[];
        liveTranscript: string;
        checklistItems: { text: string; covered: boolean }[];
        stages: ClassroomStageSnapshot[];
        acoustics: ClassroomAcousticSummary;
        boardSnaps: ClassroomBoardSnap[];
        autoDeleteAudioDays: number;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'batch_intake_commit';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        items: BatchIntakeDraftItem[];
        idempotencyKey: string;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'weekly_digest_tasks';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        weekStart: string;
        tasks: { id?: string; title: string; due_date?: string | null; note?: string | null }[];
        all?: boolean;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'studio_points_mutate';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        className: string;
        scope: 'student' | 'group';
        target: string;
        targets?: string[];
        delta: number;
        reason: string;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'studio_duty_toggle';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        className: string;
        slotIndex: number;
        done?: boolean;
        note?: string;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'parent_talk_log';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        studentId?: string | null;
        studentName: string;
        className?: string | null;
        summary: string;
        createFollowupTask?: boolean;
        followupDays?: number;
        idempotencyKey: string;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'headless_job';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        jobKind:
          | 'warmup_pdf'
          | 'layered_homework'
          | 'variant_practice'
          | 'lecture_plan'
          | 'compose_paper'
          | 'generate_doc';
        title: string;
        prompt?: string;
        contentMarkdown?: string;
        answerKey?: string;
        className?: string;
        subject?: string;
        studentName?: string;
        format?: 'latex_pdf' | 'word_docx' | 'auto';
        includeExamHeader?: boolean;
        pageLayout?: 'a4_portrait' | 'a3_two_col';
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'correction_resolve';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        className?: string;
        itemKeys?: string[];
        spokenText?: string;
        awardPoints?: boolean;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'notice_toggle';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        collectionId: string;
        op?: 'toggle' | 'batch_spoken';
        studentIds?: string[];
        spokenText?: string;
        markSubmitted?: boolean;
      };
    }
  | {
      id: string;
      workspaceId: string;
      kind: 'update_task_due';
      label: string;
      createdAt: number;
      retryCount: number;
      lastError?: string;
      payload: {
        taskId: string;
        expectedRevision: number;
        dueDate?: string;
      };
    };

export type ClassroomReviewUploader = (
  workspaceId: string,
  payload: Extract<OfflineOutboxAction, { kind: 'classroom_review_upload' }>['payload'],
) => Promise<void>;

let classroomReviewUploader: ClassroomReviewUploader | null = null;
export function registerClassroomReviewUploader(fn: ClassroomReviewUploader) {
  classroomReviewUploader = fn;
}

export type HeadlessJobReplayer = (
  workspaceId: string,
  payload: Extract<OfflineOutboxAction, { kind: 'headless_job' }>['payload'],
) => Promise<void>;

let headlessJobReplayer: HeadlessJobReplayer | null = null;
export function registerHeadlessJobReplayer(fn: HeadlessJobReplayer) {
  headlessJobReplayer = fn;
}

export function subscribeOfflineOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function listOfflineHeadlessJobsSync(
  workspaceId: string | null | undefined,
): Extract<OfflineOutboxAction, { kind: 'headless_job' }>[] {
  return filterOutboxByWorkspace(loadOfflineOutboxSync(), workspaceId).filter(
    (item): item is Extract<OfflineOutboxAction, { kind: 'headless_job' }> =>
      item.kind === 'headless_job',
  );
}

const listeners = new Set<() => void>();
export interface OutboxSyncedEvent {
  workspaceId: string | null;
  synced: number;
  remaining: number;
  syncedKinds: OfflineOutboxAction['kind'][];
}
const syncedListeners = new Set<(ev: OutboxSyncedEvent) => void>();
let cachedItems: OfflineOutboxAction[] | null = null;
let flushing = false;

function notify() {
  listeners.forEach((fn) => fn());
}

function notifySynced(ev: OutboxSyncedEvent) {
  syncedListeners.forEach((fn) => {
    try {
      fn(ev);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeOutboxSynced(listener: (ev: OutboxSyncedEvent) => void): () => void {
  syncedListeners.add(listener);
  return () => {
    syncedListeners.delete(listener);
  };
}

function getOutboxFile(): File | null {
  try {
    return new File(Paths.document, OUTBOX_FILE_NAME);
  } catch {
    return null;
  }
}

export function ensureOutboxMediaDir(): Directory | null {
  try {
    const dir = new Directory(Paths.document, OUTBOX_MEDIA_DIR);
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
    return dir;
  } catch {
    return null;
  }
}

/**
 * Copies a transient camera/recorder file URI into durable Document storage so iOS
 * never purges tmp/Cache files before an offline outbox item gets synced.
 */
export function persistFileForOutbox(sourceUri: string, preferredName: string): string {
  try {
    const dir = ensureOutboxMediaDir();
    if (!dir) return sourceUri;
    const safeName = `${Date.now()}-${preferredName.replace(/[^A-Za-z0-9._-]/g, '_')}`;
    const src = new File(sourceUri);
    const dst = new File(dir, safeName);
    if (src.exists) {
      src.copy(dst);
      return dst.uri;
    }
  } catch {
    // fallback to original URI if copy not supported
  }
  return sourceUri;
}

export function loadOfflineOutboxSync(): OfflineOutboxAction[] {
  if (cachedItems !== null) return cachedItems;
  const file = getOutboxFile();
  if (!file || !file.exists) {
    cachedItems = [];
    return cachedItems;
  }
  try {
    const raw = file.textSync();
    const parsed = JSON.parse(raw) as OfflineOutboxAction[];
    cachedItems = Array.isArray(parsed) ? parsed : [];
    return cachedItems;
  } catch {
    cachedItems = [];
    return [];
  }
}

function saveOutbox(items: OfflineOutboxAction[]) {
  cachedItems = items.slice(-MAX_OUTBOX_ITEMS);
  const file = getOutboxFile();
  if (file) {
    try {
      file.write(JSON.stringify(cachedItems));
    } catch {
      // ignore constrained storage write error
    }
  }
  notify();
}

export function makeOutboxId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function enqueueOfflineOutbox(
  item: Omit<OfflineOutboxAction, 'id' | 'createdAt' | 'retryCount'> & { id?: string },
): OfflineOutboxAction {
  const cur = loadOfflineOutboxSync();
  const full = {
    ...item,
    id: item.id || makeOutboxId(item.kind),
    createdAt: Date.now(),
    retryCount: 0,
  } as OfflineOutboxAction;
  const next = upsertOutboxItem(cur, full, MAX_OUTBOX_ITEMS);
  if (next.length === cur.length && cur.some((x) => x.id === full.id)) return full;
  saveOutbox(next);
  return full;
}

export function removeOfflineOutboxItem(id: string) {
  const cur = loadOfflineOutboxSync();
  const target = cur.find((x) => x.id === id);
  if (target) {
    // Clean up persisted durable media files when discarding an outbox item
    const uris: string[] = [];
    if (target.kind === 'upload_material') uris.push(target.payload.fileUri);
    if (target.kind === 'walkie_voice') uris.push(target.payload.audioUri);
    if (target.kind === 'classroom_review_upload') {
      uris.push(...target.payload.audioUris);
      target.payload.boardSnaps.forEach((b) => uris.push(b.localUri));
    }
    for (const u of uris) {
      if (u.includes(OUTBOX_MEDIA_DIR)) {
        try {
          const f = new File(u);
          if (f.exists) f.delete();
        } catch {
          // non-fatal
        }
      }
    }
  }
  saveOutbox(cur.filter((x) => x.id !== id));
}

async function replayOutboxItem(item: OfflineOutboxAction): Promise<void> {
  switch (item.kind) {
    case 'create_task':
      await createTask(item.workspaceId, item.payload);
      return;
    case 'move_task_stage':
      await moveTaskStage(item.workspaceId, item.payload);
      return;
    case 'create_student_event':
      await createStudentEvent(item.workspaceId, item.payload);
      return;
    case 'upsert_memory':
      await upsertMemory(item.workspaceId, item.payload);
      return;
    case 'upload_material':
      await uploadAndIntakeMaterial(item.workspaceId, item.payload);
      return;
    case 'walkie_voice': {
      const supabase = getSupabaseClient();
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('network auth session unavailable');
      const audioB64 = await readRecordingUriAsBase64(item.payload.audioUri);
      if (!audioB64) return;
      const res = await sendWalkieTalkieCommand({
        token,
        workspaceId: item.workspaceId,
        wslhSessionToken: null,
        wslhClassId: item.payload.wslhClassId ?? null,
        wslhClassName: item.payload.wslhClassName ?? null,
        screenContext: item.payload.screenContext,
        audioB64,
        audioFormat: 'm4a',
      });
      if (!res.ok) {
        throw new Error(res.error || '离线语音补传失败');
      }
      return;
    }
    case 'classroom_review_upload': {
      if (!classroomReviewUploader) {
        throw new Error('network uploader not registered');
      }
      await classroomReviewUploader(item.workspaceId, item.payload);
      return;
    }
    case 'batch_intake_commit':
      await commitBatchHomeroomIntakeApi(item.workspaceId, item.payload);
      return;
    case 'weekly_digest_tasks':
      await applyWeeklyDigestTasksApi(item.workspaceId, item.payload);
      return;
    case 'studio_points_mutate':
      await mutateClassroomPoints(item.workspaceId, item.payload);
      return;
    case 'studio_duty_toggle':
      await toggleClassroomDuty(item.workspaceId, item.payload);
      return;
    case 'parent_talk_log':
      await recordParentTalkLogApi(item.workspaceId, item.payload);
      return;
    case 'headless_job': {
      if (!headlessJobReplayer) {
        throw new Error('network headless job replayer not registered');
      }
      await headlessJobReplayer(item.workspaceId, item.payload);
      return;
    }
    case 'correction_resolve':
      await resolveCorrectionLedgerApi(item.workspaceId, item.payload);
      return;
    case 'notice_toggle':
      await mutateNoticeCollectionApi(item.workspaceId, item.payload);
      return;
    case 'update_task_due':
      await updateTaskFields(item.workspaceId, {
        taskId: item.payload.taskId,
        expectedRevision: item.payload.expectedRevision,
        dueDate: item.payload.dueDate ?? undefined,
      });
      return;
  }
}

export async function flushOfflineOutbox(workspaceId?: string | null): Promise<{
  synced: number;
  remaining: number;
  syncedKinds: OfflineOutboxAction['kind'][];
}> {
  const initial = loadOfflineOutboxSync();
  if (flushing || initial.length === 0) {
    return {
      synced: 0,
      remaining: workspaceId ? initial.filter((x) => x.workspaceId === workspaceId).length : initial.length,
      syncedKinds: [],
    };
  }
  flushing = true;
  let synced = 0;
  const syncedKinds: OfflineOutboxAction['kind'][] = [];
  try {
    const cur = loadOfflineOutboxSync();
    const kept: OfflineOutboxAction[] = [];
    for (const item of cur) {
      if (workspaceId && item.workspaceId !== workspaceId) {
        kept.push(item);
        continue;
      }
      try {
        await replayOutboxItem(item);
        synced += 1;
        syncedKinds.push(item.kind);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '网络暂不可用';
        if (classifyOutboxReplayFailure(err, item.retryCount) === 'keep_retry') {
          kept.push({
            ...item,
            retryCount: item.retryCount + 1,
            lastError: msg,
          });
        }
      }
    }
    saveOutbox(kept);
    const remaining = workspaceId
      ? kept.filter((x) => x.workspaceId === workspaceId).length
      : kept.length;
    if (synced > 0) {
      notifySynced({
        workspaceId: workspaceId ?? null,
        synced,
        remaining,
        syncedKinds,
      });
    }
    return {
      synced,
      remaining,
      syncedKinds,
    };
  } finally {
    flushing = false;
  }
}

export async function retryOfflineOutboxItem(id: string): Promise<{
  ok: boolean;
  error?: string;
}> {
  const cur = loadOfflineOutboxSync();
  const target = cur.find((x) => x.id === id);
  if (!target) return { ok: true };
  try {
    await replayOutboxItem(target);
    const latest = loadOfflineOutboxSync();
    const next = latest.filter((x) => x.id !== id);
    saveOutbox(next);
    const remaining = next.filter((x) => x.workspaceId === target.workspaceId).length;
    notifySynced({
      workspaceId: target.workspaceId,
      synced: 1,
      remaining,
      syncedKinds: [target.kind],
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '网络暂不可用';
    const latest = loadOfflineOutboxSync();
    const next = latest.map((x) =>
      x.id === id ? { ...x, retryCount: x.retryCount + 1, lastError: msg } : x,
    );
    saveOutbox(next);
    return { ok: false, error: msg };
  }
}

export function clearAllOfflineOutboxData(): void {
  cachedItems = [];
  try {
    const file = getOutboxFile();
    if (file && file.exists) {
      file.delete();
    }
  } catch {
    // ignore
  }
  try {
    const dir = new Directory(Paths.document, OUTBOX_MEDIA_DIR);
    if (dir.exists) {
      dir.delete();
    }
  } catch {
    // ignore
  }
  notify();
}

export function useOfflineOutbox(
  workspaceId: string | null,
  options?: { onSynced?: (ev: OutboxSyncedEvent) => void },
) {
  const [items, setItems] = useState<OfflineOutboxAction[]>(() =>
    filterOutboxByWorkspace(loadOfflineOutboxSync(), workspaceId),
  );
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (!options?.onSynced) return;
    const cb = options.onSynced;
    return subscribeOutboxSynced((ev) => {
      if (!workspaceId || !ev.workspaceId || ev.workspaceId === workspaceId) {
        cb(ev);
      }
    });
  }, [options?.onSynced, workspaceId]);

  useEffect(() => {
    const syncLocal = () => {
      setItems(filterOutboxByWorkspace(loadOfflineOutboxSync(), workspaceId));
    };
    syncLocal();
    listeners.add(syncLocal);
    return () => {
      listeners.delete(syncLocal);
    };
  }, [workspaceId]);

  const flushNow = useCallback(async () => {
    if (!workspaceId) return { synced: 0, remaining: 0, syncedKinds: [] as OfflineOutboxAction['kind'][] };
    setSyncing(true);
    try {
      return await flushOfflineOutbox(workspaceId);
    } finally {
      setSyncing(false);
    }
  }, [workspaceId]);

  // Automatic flush when returning to foreground + gentle 25s retry loop while items are queued
  useEffect(() => {
    if (!workspaceId) return;
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && loadOfflineOutboxSync().some((x) => x.workspaceId === workspaceId)) {
        void flushOfflineOutbox(workspaceId);
      }
    });
    const timer = setInterval(() => {
      if (loadOfflineOutboxSync().some((x) => x.workspaceId === workspaceId)) {
        void flushOfflineOutbox(workspaceId);
      }
    }, 25_000);
    return () => {
      appSub.remove();
      clearInterval(timer);
    };
  }, [workspaceId]);

  return {
    items,
    count: items.length,
    syncing,
    flushNow,
    retryItem: retryOfflineOutboxItem,
    removeItem: removeOfflineOutboxItem,
  };
}
