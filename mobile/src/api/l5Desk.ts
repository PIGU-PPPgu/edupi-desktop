import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import type { SourceHealthSummary } from './sourceHealth';
import { getSupabaseClient } from './supabase';

async function getAccessToken(forceRefresh = false): Promise<string> {
  const supabase = getSupabaseClient();
  if (forceRefresh) {
    const { data, error } = await supabase.auth.refreshSession();
    if (error || !data.session?.access_token) {
      throw new EduPiApiError('unauthorized', '登录已过期，请重新登录。', 401);
    }
    return data.session.access_token;
  }
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new EduPiApiError('unauthorized', '登录状态无效，请重新登录。', 401);
  }
  return data.session.access_token;
}

async function requestL5<T>(params: {
  method: 'GET' | 'POST';
  workspaceId: string;
  query?: string;
  body?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<T> {
  const url = `${SUPABASE_URL}/functions/v1/edupi-mobile-chat${params.query ? `?${params.query}` : ''}`;
  const runOnce = async (token: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 25_000);
    try {
      const resp = await fetch(url, {
        method: params.method,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'x-edupi-workspace-id': params.workspaceId,
          ...(params.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(params.method === 'POST' ? { body: JSON.stringify(params.body || {}) } : {}),
      });
      const txt = await resp.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = txt ? (JSON.parse(txt) as Record<string, unknown>) : {};
      } catch {
        parsed = {};
      }
      return { resp, parsed };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new EduPiApiError('timeout', '云端处理超时，请稍后下拉刷新查看成品。', 504);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  let token = await getAccessToken(false);
  let { resp, parsed } = await runOnce(token);
  if (resp.status === 401) {
    token = await getAccessToken(true);
    const retry = await runOnce(token);
    resp = retry.resp;
    parsed = retry.parsed;
  }
  if (!resp.ok) {
    throw new EduPiApiError(
      String(parsed.code || 'request_failed'),
      String(parsed.error || `云端服务返回 HTTP ${resp.status}`),
      resp.status,
    );
  }
  return parsed as T;
}

export type L5SourceKind =
  | 'dingtalk'
  | 'feishu'
  | 'timetable'
  | 'zhixue'
  | 'desktop_folder'
  | 'manual_clip';
export type L5DeliverableStatus = 'ready' | 'downloaded' | 'tweaking' | 'submitted' | 'skipped';

export interface L5TimelineItem {
  id: string;
  time_label: string;
  title: string;
  tag: string;
  kind: 'class' | 'deadline' | 'meeting';
  source_kind: L5SourceKind;
  urgent: boolean;
}

export interface L5ReadyDeliverable {
  item_id: string;
  dedupe_key: string;
  signal_id: string | null;
  source_kind: L5SourceKind;
  source_badge: string;
  urgency_tag: string;
  title: string;
  why_now: string;
  action_kind: 'submit_file' | 'class_prep' | 'exam_review' | 'followup';
  deliverable_format: 'latex_pdf' | 'word_docx' | 'xlsx' | 'pptx';
  artifact_id: string | null;
  material_id: string | null;
  storage_path: string;
  file_name: string;
  file_kind: 'pdf' | 'word' | 'excel' | 'ppt';
  size_bytes: number;
  page_count: number | null;
  engine: 'xelatex' | 'docx_omml' | 'xlsx' | 'pptx';
  workflow_summary: string;
  status: L5DeliverableStatus;
  tweak_hint: string;
  updated_at: string;
  download_url?: string | null;
}

export interface L5ActionKit {
  kind: 'school_notice' | 'file_submit' | 'class_prep' | 'exam_review' | 'overdue_followup';
  audience: 'teacher_self' | 'parents_group' | 'students';
  audience_label: string;
  deadline_label: string | null;
  is_overdue: boolean;
  deliverables: string[];
  checklist: string[];
  draft_title: string | null;
  draft_text: string | null;
  task_preset: {
    title: string;
    due_date: string;
    note: string;
  };
  external_send: false;
}

export interface L5HighValueAlert {
  id: string;
  signal_id?: string | null;
  dedupe_key?: string;
  status?: 'open' | 'done' | 'dismissed';
  source_kind: L5SourceKind;
  source_badge: string;
  urgency_tag: string;
  title: string;
  fact: string;
  action_label: string;
  action_prompt: string;
  action_kit?: L5ActionKit;
}

export interface L5DeskSettings {
  workspace_id: string;
  enabled: boolean;
  morning_push_time: string;
  preproduce_time: string;
  daily_max_files: number;
  strict_no_noise: boolean;
  sources_enabled: {
    dingtalk: boolean;
    timetable: boolean;
    zhixue: boolean;
    desktop_folder: boolean;
  };
  last_dingtalk_sync_at: string | null;
  last_desktop_sync_at: string | null;
}

export interface L5MorningBrief {
  brief_id: string;
  workspace_id: string;
  brief_date: string;
  headline: string;
  timeline: L5TimelineItem[];
  deliverables: L5ReadyDeliverable[];
  alerts: L5HighValueAlert[];
  sources: {
    dingtalk_signals: number;
    timetable_today_slots: number;
    zhixue_synced_at: string | null;
    zhixue_weak_count: number;
    desktop_folder_signals: number;
    last_dingtalk_sync_at: string | null;
    last_desktop_sync_at: string | null;
  };
  pushed_at: string | null;
  generated_at: string;
  updated_at: string;
}

export interface L5MorningDeskResponse {
  ok: boolean;
  settings: L5DeskSettings;
  brief: L5MorningBrief | null;
  source_health?: SourceHealthSummary;
  pending_signals: {
    signal_id: string;
    source_kind: L5SourceKind;
    title: string;
    summary: string;
    due_date: string | null;
    due_time: string | null;
    status: string;
    action_kit?: L5ActionKit;
  }[];
}

export async function fetchL5MorningDesk(
  workspaceId: string,
  briefDate?: string,
): Promise<L5MorningDeskResponse> {
  const qs = `mode=l5_morning_desk${briefDate ? `&date=${encodeURIComponent(briefDate)}` : ''}`;
  return requestL5<L5MorningDeskResponse>({ method: 'GET', workspaceId, query: qs });
}

export async function ingestL5NoticeClip(
  workspaceId: string,
  params: {
    noticeText: string;
    sourceKind?: 'dingtalk' | 'manual_clip';
    autoProduce?: boolean;
  },
): Promise<{ ok: boolean; accepted: number; filtered_noise: number }> {
  return requestL5<{ ok: boolean; accepted: number; filtered_noise: number }>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'l5_ingest_signals',
      source_kind: params.sourceKind || 'dingtalk',
      notice_text: params.noticeText,
      auto_produce: params.autoProduce !== false,
    },
    timeoutMs: 30_000,
  });
}

export async function runL5MorningBuild(
  workspaceId: string,
  opts: { forceRebuild?: boolean; maxFiles?: number } = {},
): Promise<{ ok: boolean; brief: L5MorningBrief; produced_now: number }> {
  return requestL5<{ ok: boolean; brief: L5MorningBrief; produced_now: number }>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'l5_run_morning_build',
      produce_files: true,
      force_rebuild: opts.forceRebuild === true,
      ...(typeof opts.maxFiles === 'number' ? { max_files: opts.maxFiles } : {}),
    },
    timeoutMs: 180_000,
  });
}

export async function actOnL5Deliverable(
  workspaceId: string,
  params: {
    itemId: string;
    statusAction: L5DeliverableStatus;
    briefDate?: string;
  },
): Promise<{ ok: boolean; item: L5ReadyDeliverable; tweak_chat_prompt?: string }> {
  return requestL5<{ ok: boolean; item: L5ReadyDeliverable; tweak_chat_prompt?: string }>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'l5_deliverable_action',
      item_id: params.itemId,
      status_action: params.statusAction,
      ...(params.briefDate ? { brief_date: params.briefDate } : {}),
    },
    timeoutMs: 20_000,
  });
}

export type L5PendingSignalItem = L5MorningDeskResponse['pending_signals'][number];

export async function actOnL5Alert(
  workspaceId: string,
  params: {
    targetKind?: 'alert' | 'timeline';
    targetId: string;
    signalId?: string | null;
    statusAction?: 'done' | 'dismissed';
    briefDate?: string;
  },
): Promise<{ ok: boolean; resolved_signal_id: string | null; headline: string | null }> {
  return requestL5<{ ok: boolean; resolved_signal_id: string | null; headline: string | null }>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'l5_alert_action',
      target_kind: params.targetKind || 'alert',
      target_id: params.targetId,
      ...(params.signalId ? { signal_id: params.signalId } : {}),
      status_action: params.statusAction || 'done',
      ...(params.briefDate ? { brief_date: params.briefDate } : {}),
    },
    timeoutMs: 20_000,
  });
}

export async function actOnL5Signals(
  workspaceId: string,
  params: {
    signalIds?: string[];
    clearAllPending?: boolean;
    sourceKind?: L5SourceKind;
    statusAction?: 'done' | 'dismissed';
    briefDate?: string;
  },
): Promise<{ ok: boolean; updated_count: number; headline: string | null }> {
  return requestL5<{ ok: boolean; updated_count: number; headline: string | null }>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'l5_signal_action',
      ...(params.signalIds ? { signal_ids: params.signalIds } : {}),
      ...(params.clearAllPending ? { clear_all_pending: true } : {}),
      ...(params.sourceKind ? { source_kind: params.sourceKind } : {}),
      status_action: params.statusAction || 'done',
      ...(params.briefDate ? { brief_date: params.briefDate } : {}),
    },
    timeoutMs: 20_000,
  });
}

export async function convertL5SignalToTask(
  workspaceId: string,
  params: {
    signalId?: string | null;
    alertId?: string | null;
    title: string;
    dueDate?: string | null;
    note?: string | null;
    markDone?: boolean;
    briefDate?: string;
  },
): Promise<{
  ok: boolean;
  task_id: string;
  created: boolean;
  deduped: boolean;
  headline: string | null;
  external_send: false;
}> {
  return requestL5<{
    ok: boolean;
    task_id: string;
    created: boolean;
    deduped: boolean;
    headline: string | null;
    external_send: false;
  }>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'l5_signal_to_task',
      ...(params.signalId ? { signal_id: params.signalId } : {}),
      ...(params.alertId ? { alert_id: params.alertId } : {}),
      title: params.title,
      ...(params.dueDate ? { due_date: params.dueDate } : {}),
      ...(params.note ? { note: params.note } : {}),
      mark_done: params.markDone === true,
      ...(params.briefDate ? { brief_date: params.briefDate } : {}),
    },
    timeoutMs: 20_000,
  });
}

export async function updateL5DeskSettings(
  workspaceId: string,
  patch: Partial<{
    enabled: boolean;
    morning_push_time: string;
    preproduce_time: string;
    daily_max_files: number;
    strict_no_noise: boolean;
    sources_enabled: Partial<L5DeskSettings['sources_enabled']>;
  }>,
): Promise<{ ok: boolean; settings: L5DeskSettings }> {
  return requestL5<{ ok: boolean; settings: L5DeskSettings }>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'l5_update_settings',
      ...patch,
    },
    timeoutMs: 20_000,
  });
}
