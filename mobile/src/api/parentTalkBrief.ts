import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';

export interface ParentTalkDraft {
  kind: 'invite' | 'summary';
  title: string;
  body: string;
}

export interface ParentTalkOutlineStep {
  step: 1 | 2 | 3;
  heading: string;
  bullets: string[];
}

export interface ParentTalkBrief {
  ok: true;
  student_id: string | null;
  student_name: string;
  class_name: string | null;
  window_days: number;
  headline: string;
  metrics: {
    positive_count: number;
    concern_count: number;
    leave_count: number;
    points_net: number;
    points_plus: number;
    points_minus: number;
    duty_count: number;
    prior_parent_talks: number;
  };
  strengths: string[];
  concerns: string[];
  weak_points: string[];
  prior_talks: { date: string; summary: string }[];
  outline: ParentTalkOutlineStep[];
  drafts: ParentTalkDraft[];
  suggested_followup_date: string;
  suggested_followup_title: string;
  generated_at: string;
  external_send: false;
}

export interface ParentTalkLogResponse {
  ok: true;
  event_id: string;
  event_deduped: boolean;
  task_id: string | null;
  task_created: boolean;
  followup_due_date: string | null;
  external_send: false;
}

async function requestParentTalk<T>(params: {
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
    const timer = setTimeout(() => controller.abort(), 20_000);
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
        throw new EduPiApiError('timeout', '请求超时，请稍后重试。', 504);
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

export async function fetchStudentParentTalkBriefApi(
  workspaceId: string,
  params: {
    studentId?: string | null;
    studentName?: string | null;
    className?: string | null;
    windowDays?: number;
  },
): Promise<ParentTalkBrief> {
  const qs = new URLSearchParams({ mode: 'student_parent_brief' });
  if (params.studentId) qs.set('student_id', params.studentId);
  if (params.studentName) qs.set('student_name', params.studentName);
  if (params.className) qs.set('class_name', params.className);
  if (typeof params.windowDays === 'number' && Number.isFinite(params.windowDays)) {
    qs.set('window_days', String(params.windowDays));
  }
  return requestParentTalk<ParentTalkBrief>({
    method: 'GET',
    workspaceId,
    query: qs.toString(),
  });
}

export async function recordParentTalkLogApi(
  workspaceId: string,
  params: {
    studentId?: string | null;
    studentName: string;
    className?: string | null;
    summary: string;
    createFollowupTask?: boolean;
    followupDays?: number;
    idempotencyKey?: string;
  },
): Promise<ParentTalkLogResponse> {
  return requestParentTalk<ParentTalkLogResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'parent_talk_log',
      ...(params.studentId ? { student_id: params.studentId } : {}),
      student_name: params.studentName,
      ...(params.className ? { class_name: params.className } : {}),
      summary: params.summary,
      create_followup_task: params.createFollowupTask === true,
      ...(typeof params.followupDays === 'number' ? { followup_days: params.followupDays } : {}),
      ...(params.idempotencyKey ? { idempotency_key: params.idempotencyKey } : {}),
    },
  });
}
