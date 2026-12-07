import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';

export interface WeeklyDigestDraft {
  tone: 'gentle' | 'objective' | 'praise';
  title: string;
  body: string;
}

export interface WeeklyFocusStudent {
  student_name: string;
  class_name: string | null;
  score_tag: string;
  concern_count: number;
  leave_count: number;
  points_net: number;
  reasons: string[];
  positive_anchor: string | null;
  drafts: WeeklyDigestDraft[];
}

export interface WeeklyPraiseStudent {
  student_name: string;
  class_name: string | null;
  score_tag: string;
  positive_count: number;
  points_net: number;
  highlights: string[];
  draft: WeeklyDigestDraft;
}

export interface WeeklyCommentEvidenceItem {
  student_name: string;
  class_name: string | null;
  bullet: string;
}

export interface WeeklyNextActionItem {
  id: string;
  category: 'followup' | 'duty' | 'task' | 'meeting' | 'signals';
  priority: 'high' | 'normal';
  title: string;
  due_date: string;
  reason: string;
  note: string;
}

export interface WeeklyDigestMetrics {
  events_total: number;
  events_positive: number;
  events_concern: number;
  events_leave: number;
  points_plus_count: number;
  points_minus_count: number;
  duty_done_count: number;
  duty_total_count: number;
  duty_friday_spread: number;
  mentor_logs_count: number;
  mentor_missed_count: number;
  open_tasks_count: number;
  overdue_tasks_count: number;
  pending_signals_count: number;
}

export interface WeeklyHomeroomDigest {
  ok: true;
  week_start: string;
  week_end: string;
  week_label: string;
  week_offset: number;
  class_name: string | null;
  available_classes: string[];
  headline: string;
  metrics: WeeklyDigestMetrics;
  focus_students: WeeklyFocusStudent[];
  praise_students: WeeklyPraiseStudent[];
  comment_evidence: WeeklyCommentEvidenceItem[];
  meeting_points: string[];
  zero_name_leak_verified: boolean;
  next_week_actions: WeeklyNextActionItem[];
  markdown: string;
  generated_at: string;
  external_send: false;
}

async function requestDigest<T>(params: {
  method: 'GET' | 'POST';
  workspaceId: string;
  query?: string;
  body?: Record<string, unknown>;
}): Promise<T> {
  const supabase = getSupabaseClient();
  const getToken = async (forceRefresh: boolean) => {
    const res = forceRefresh
      ? await supabase.auth.refreshSession()
      : await supabase.auth.getSession();
    if (res.error || !res.data.session?.access_token) {
      throw new EduPiApiError('unauthorized', '登录状态无效，请重新登录。', 401);
    }
    return res.data.session.access_token;
  };
  const url = `${SUPABASE_URL}/functions/v1/edupi-mobile-chat${params.query ? `?${params.query}` : ''}`;
  const runOnce = async (token: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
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
        throw new EduPiApiError('timeout', '加载周报超时，请稍后重试。', 504);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  let token = await getToken(false);
  let { resp, parsed } = await runOnce(token);
  if (resp.status === 401) {
    token = await getToken(true);
    const retry = await runOnce(token);
    resp = retry.resp;
    parsed = retry.parsed;
  }
  if (!resp.ok) {
    throw new EduPiApiError(
      String(parsed.code || 'request_failed'),
      String(parsed.message || parsed.error || `请求失败（HTTP ${resp.status}）`),
      resp.status,
    );
  }
  return parsed as T;
}

export async function fetchWeeklyHomeroomDigestApi(
  workspaceId: string,
  opts: { className?: string | null; weekOffset?: number } = {},
): Promise<WeeklyHomeroomDigest> {
  const qsParts = ['mode=weekly_homeroom_digest'];
  if (opts.className) qsParts.push(`class_name=${encodeURIComponent(opts.className)}`);
  if (typeof opts.weekOffset === 'number' && opts.weekOffset !== 0) {
    qsParts.push(`week_offset=${encodeURIComponent(String(opts.weekOffset))}`);
  }
  return requestDigest<WeeklyHomeroomDigest>({
    method: 'GET',
    workspaceId,
    query: qsParts.join('&'),
  });
}

export async function applyWeeklyDigestTasksApi(
  workspaceId: string,
  params: {
    weekStart: string;
    tasks: { id?: string; title: string; due_date?: string | null; note?: string | null }[];
    all?: boolean;
  },
): Promise<{
  ok: boolean;
  created: number;
  deduped: number;
  summary: string;
  external_send: false;
}> {
  return requestDigest({
    method: 'POST',
    workspaceId,
    body: {
      action: 'weekly_digest_apply',
      action_kind: params.all ? 'create_all_tasks' : 'create_task',
      week_start: params.weekStart,
      tasks: params.tasks,
    },
  });
}

export async function applyWeeklyDigestCommentEvidenceApi(
  workspaceId: string,
  params: {
    weekStart: string;
    className?: string | null;
    evidenceItems: WeeklyCommentEvidenceItem[];
  },
): Promise<{
  ok: boolean;
  appended: number;
  skipped: number;
  summary: string;
  external_send: false;
}> {
  return requestDigest({
    method: 'POST',
    workspaceId,
    body: {
      action: 'weekly_digest_apply',
      action_kind: 'append_comment_evidence',
      week_start: params.weekStart,
      ...(params.className ? { class_name: params.className } : {}),
      evidence_items: params.evidenceItems,
    },
  });
}
