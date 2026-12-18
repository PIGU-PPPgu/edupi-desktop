// M125 (P2): Headless Background Job Client + Reactive Pub-Sub Store
// Allows any screen or sheet to trigger real background PDF/Word/Prep generation
// WITHOUT forcing the teacher into `/chat` with a raw pasted prompt.

import { useEffect, useState } from 'react';
import {
  enqueueOfflineOutbox,
  isLikelyNetworkErrorMessage,
  listOfflineHeadlessJobsSync,
  registerHeadlessJobReplayer,
  subscribeOfflineOutbox,
} from '@/utils/offlineOutbox';
import { buildOfflineHeadlessJobView } from '@/utils/offlineOutboxLogic';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';

export type HeadlessJobKind =
  | 'warmup_pdf'
  | 'layered_homework'
  | 'variant_practice'
  | 'lecture_plan'
  | 'compose_paper'
  | 'generate_doc';

export interface HeadlessJobDeliverable {
  artifact_id: string;
  title: string;
  file_name: string;
  format: 'pdf' | 'docx' | 'md';
  mime_type: string;
  storage_path: string;
  signed_url: string;
  size_bytes: number;
  preview_excerpt: string;
  applied_template?: string | null;
  ready_for_one_tap_render?: boolean;
}

export interface HeadlessJobView {
  run_id: string;
  job_kind: string;
  capability_id: string;
  title: string;
  class_name: string;
  subject: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  error_message: string | null;
  deliverable: HeadlessJobDeliverable | null;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
  offlineQueued?: boolean;
  offlineOutboxId?: string;
}

export interface CreateHeadlessJobParams {
  workspaceId: string;
  jobKind: HeadlessJobKind;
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
  sync?: boolean;
}

async function callHeadlessEdge<T>(params: {
  method: 'GET' | 'POST';
  workspaceId: string;
  query?: string;
  body?: Record<string, unknown>;
}): Promise<T> {
  const client = getSupabaseClient();
  const {
    data: { session },
  } = await client.auth.getSession();
  const token = session?.access_token?.trim();
  if (!token) {
    throw new EduPiApiError('登录已过期，请重新登录', 'unauthorized', 401);
  }
  const baseUrl = SUPABASE_URL.replace(/\/+$/u, '');
  const url =
    params.method === 'GET'
      ? `${baseUrl}/functions/v1/edupi-mobile-chat?${params.query || ''}`
      : `${baseUrl}/functions/v1/edupi-mobile-chat`;
  const resp = await fetch(url, {
    method: params.method,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-edupi-workspace-id': params.workspaceId,
    },
    ...(params.method === 'POST' ? { body: JSON.stringify(params.body || {}) } : {}),
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || payload?.ok === false) {
    throw new EduPiApiError(
      String(payload?.error || payload?.message || `后台任务请求失败 (${resp.status})`),
      String(payload?.code || 'headless_job_failed'),
      resp.status,
    );
  }
  return payload as T;
}

export async function createHeadlessJobApi(
  params: CreateHeadlessJobParams,
): Promise<{ ok: true; job: HeadlessJobView; external_send: false }> {
  return callHeadlessEdge<{ ok: true; job: HeadlessJobView; external_send: false }>({
    method: 'POST',
    workspaceId: params.workspaceId,
    body: {
      action: 'headless_job_create',
      job_kind: params.jobKind,
      title: params.title,
      ...(params.prompt ? { prompt: params.prompt } : {}),
      ...(params.contentMarkdown ? { content_markdown: params.contentMarkdown } : {}),
      ...(params.answerKey ? { answer_key: params.answerKey } : {}),
      ...(params.className ? { class_name: params.className } : {}),
      ...(params.subject ? { subject: params.subject } : {}),
      ...(params.studentName ? { student_name: params.studentName } : {}),
      ...(params.format ? { format: params.format } : {}),
      ...(params.includeExamHeader !== undefined
        ? { include_exam_header: params.includeExamHeader }
        : {}),
      ...(params.pageLayout ? { page_layout: params.pageLayout } : {}),
      ...(params.sync ? { sync: true } : {}),
    },
  });
}

export async function listHeadlessJobsApi(
  workspaceId: string,
  limit = 12,
): Promise<{ ok: true; jobs: HeadlessJobView[]; external_send: false }> {
  return callHeadlessEdge<{ ok: true; jobs: HeadlessJobView[]; external_send: false }>({
    method: 'GET',
    workspaceId,
    query: `mode=headless_jobs_list&limit=${Math.max(1, Math.min(40, limit))}`,
  });
}

export async function retryHeadlessJobApi(params: {
  workspaceId: string;
  runId: string;
  targetFormat?: 'latex_pdf' | 'word_docx' | null;
}): Promise<{ ok: true; job: HeadlessJobView; external_send: false }> {
  return callHeadlessEdge<{ ok: true; job: HeadlessJobView; external_send: false }>({
    method: 'POST',
    workspaceId: params.workspaceId,
    body: {
      action: 'headless_job_retry',
      run_id: params.runId,
      ...(params.targetFormat ? { target_format: params.targetFormat } : {}),
    },
  });
}

// ============================================================================
// Lightweight Global Pub-Sub Store for Instant Cross-Screen Status Banners
// ============================================================================

interface HeadlessStoreState {
  workspaceId: string | null;
  jobs: HeadlessJobView[];
  dismissedRunIds: Record<string, true>;
  snapshotAtMs: number;
}

const store: HeadlessStoreState = {
  workspaceId: null,
  jobs: [],
  dismissedRunIds: {},
  snapshotAtMs: Date.now(),
};

const listeners = new Set<() => void>();
let pollTimer: ReturnType<typeof setInterval> | null = null;

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

function hasActiveJobs(jobs: HeadlessJobView[]): boolean {
  return jobs.some((j) => j.status === 'queued' || j.status === 'running');
}

function ensurePolling(workspaceId: string) {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    if (!store.workspaceId || store.workspaceId !== workspaceId) {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      return;
    }
    void refreshHeadlessJobs(workspaceId).then((jobs) => {
      if (!hasActiveJobs(jobs) && pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    });
  }, 3200);
}

export async function refreshHeadlessJobs(workspaceId: string, limit = 20): Promise<HeadlessJobView[]> {
  if (!workspaceId) return [];
  try {
    const res = await listHeadlessJobsApi(workspaceId, limit);
    store.workspaceId = workspaceId;
    store.jobs = Array.isArray(res.jobs) ? res.jobs : [];
    store.snapshotAtMs = Date.now();
    notifyListeners();
    if (hasActiveJobs(store.jobs)) {
      ensurePolling(workspaceId);
    }
    return store.jobs;
  } catch {
    return store.jobs;
  }
}

export async function retryOrConvertHeadlessJob(params: {
  workspaceId: string;
  runId: string;
  targetFormat?: 'latex_pdf' | 'word_docx' | null;
}): Promise<HeadlessJobView> {
  const res = await retryHeadlessJobApi(params);
  const job = res.job;
  store.workspaceId = params.workspaceId;
  store.jobs = [job, ...store.jobs.filter((x) => x.run_id !== job.run_id)].slice(0, 24);
  store.snapshotAtMs = Date.now();
  delete store.dismissedRunIds[job.run_id];
  notifyListeners();
  if (job.status === 'queued' || job.status === 'running') {
    ensurePolling(params.workspaceId);
  }
  return job;
}

function upsertJobIntoStore(workspaceId: string, job: HeadlessJobView) {
  store.workspaceId = workspaceId;
  store.jobs = [job, ...store.jobs.filter((x) => x.run_id !== job.run_id)].slice(0, 24);
  store.snapshotAtMs = Date.now();
  delete store.dismissedRunIds[job.run_id];
  notifyListeners();
  if (job.status === 'queued' || job.status === 'running') {
    ensurePolling(workspaceId);
  }
}

// M134: Register offline outbox replayer so queued headless jobs auto-submit upon reconnect.
registerHeadlessJobReplayer(async (workspaceId, payload) => {
  const res = await createHeadlessJobApi({
    workspaceId,
    ...payload,
  });
  upsertJobIntoStore(workspaceId, res.job);
});

export async function triggerHeadlessJob(
  params: CreateHeadlessJobParams,
): Promise<HeadlessJobView> {
  try {
    const res = await createHeadlessJobApi(params);
    upsertJobIntoStore(params.workspaceId, res.job);
    return res.job;
  } catch (err) {
    if (isLikelyNetworkErrorMessage(err)) {
      const queued = enqueueOfflineOutbox({
        workspaceId: params.workspaceId,
        kind: 'headless_job',
        label: `后台直出 · ${params.title}`,
        payload: {
          jobKind: params.jobKind,
          title: params.title,
          ...(params.prompt ? { prompt: params.prompt } : {}),
          ...(params.contentMarkdown ? { contentMarkdown: params.contentMarkdown } : {}),
          ...(params.answerKey ? { answerKey: params.answerKey } : {}),
          ...(params.className ? { className: params.className } : {}),
          ...(params.subject ? { subject: params.subject } : {}),
          ...(params.studentName ? { studentName: params.studentName } : {}),
          ...(params.format ? { format: params.format } : {}),
          ...(params.includeExamHeader !== undefined
            ? { includeExamHeader: params.includeExamHeader }
            : {}),
          ...(params.pageLayout ? { pageLayout: params.pageLayout } : {}),
        },
      });
      notifyListeners();
      return buildOfflineHeadlessJobView(
        queued as Extract<typeof queued, { kind: 'headless_job' }>,
      );
    }
    throw err;
  }
}

export function dismissHeadlessJobBanner(runId: string) {
  store.dismissedRunIds[runId] = true;
  notifyListeners();
}

export function useHeadlessJobs(workspaceId: string | null) {
  const [, setTick] = useState(0);

  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    const unsubOutbox = subscribeOfflineOutbox(fn);
    if (workspaceId && store.workspaceId !== workspaceId) {
      void refreshHeadlessJobs(workspaceId);
    }
    return () => {
      listeners.delete(fn);
      unsubOutbox();
    };
  }, [workspaceId]);

  const offlineJobs: HeadlessJobView[] = listOfflineHeadlessJobsSync(workspaceId).map((item) =>
    buildOfflineHeadlessJobView(item),
  );
  const mergedJobs: HeadlessJobView[] = [...offlineJobs, ...store.jobs];

  const refNowMs = store.snapshotAtMs;
  const visibleJobs = mergedJobs
    .filter((j) => {
      if (store.dismissedRunIds[j.run_id]) return false;
      if (j.offlineQueued) return true;
      if (j.capability_id.startsWith('headless:')) {
        return (
          j.status === 'queued' ||
          j.status === 'running' ||
          j.status === 'failed' ||
          (j.status === 'completed' && Boolean(j.deliverable))
        );
      }
      // M130: Surface fresh silent background drafts (`auto:*`) created by event-bus
      // so teachers can 1-tap render them into PDF/Word or export directly.
      if (j.capability_id.startsWith('auto:') && j.status === 'completed' && Boolean(j.deliverable)) {
        const updatedMs = Date.parse(j.updated_at || '');
        if (!Number.isFinite(updatedMs)) return true;
        return refNowMs - updatedMs <= 36 * 3_600_000;
      }
      return false;
    })
    .sort((a, b) => {
      const rank = (j: HeadlessJobView) =>
        j.offlineQueued
          ? 0
          : j.status === 'queued' || j.status === 'running'
            ? 1
            : j.capability_id.startsWith('headless:')
              ? 2
              : 3;
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return (Date.parse(b.updated_at || '') || 0) - (Date.parse(a.updated_at || '') || 0);
    });

  return {
    jobs: mergedJobs,
    visibleJobs,
    offlineCount: offlineJobs.length,
    runningCount: visibleJobs.filter((j) => !j.offlineQueued && (j.status === 'queued' || j.status === 'running')).length,
    refresh: () => (workspaceId ? refreshHeadlessJobs(workspaceId) : Promise.resolve([])),
    dismiss: dismissHeadlessJobBanner,
  };
}
