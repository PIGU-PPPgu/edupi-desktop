import { assertClientConfig, SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { assertMobileDashboardResponse, EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';
import type {
  MobileDashboardPayload,
  ResourceItem,
  StudentEventRecord,
  WorkspaceRecord,
} from './types';

function makeRequestId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`;
}

export function normalizeAccountEmail(account: string): string {
  const trimmed = account.trim();
  return trimmed.includes('@') ? trimmed : `${trimmed}@edupi.local`;
}

export async function signInWithPassword(account: string, password: string) {
  const supabase = getSupabaseClient();
  const email = normalizeAccountEmail(account);
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    const msg = error?.message || '';
    if (msg.toLowerCase().includes('invalid') || error?.status === 400) {
      throw new EduPiApiError('invalid_credentials', '账号或密码不正确。', 401);
    }
    throw new EduPiApiError('auth_failed', error?.message || '登录失败，请稍后重试。', error?.status || 500);
  }
  return data.session;
}

export async function signOutAccount(): Promise<void> {
  const supabase = getSupabaseClient();
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
}

async function getValidAccessToken(forceRefresh = false): Promise<string> {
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

  const expiresAtMs = (data.session.expires_at ?? 0) * 1000;
  if (expiresAtMs > 0 && expiresAtMs - Date.now() < 30_000) {
    const refreshed = await supabase.auth.refreshSession();
    if (refreshed.data.session?.access_token) {
      return refreshed.data.session.access_token;
    }
  }

  return data.session.access_token;
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  query?: Record<string, string | number | undefined | null>;
  body?: Record<string, unknown>;
  workspaceId?: string;
  idempotencyKey?: string;
  headers?: Record<string, string>;
}

async function fetchJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  assertClientConfig();
  const method = options.method || (options.body ? 'POST' : 'GET');

  const buildUrl = () => {
    const url = new URL(`${SUPABASE_URL}${path}`);
    if (options.query) {
      for (const [key, val] of Object.entries(options.query)) {
        if (val !== undefined && val !== null && String(val).length > 0) {
          url.searchParams.set(key, String(val));
        }
      }
    }
    return url.toString();
  };

  const runOnce = async (token: string) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(buildUrl(), {
        method,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...(options.workspaceId ? { 'x-edupi-workspace-id': options.workspaceId } : {}),
          ...(options.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {}),
          ...(options.headers || {}),
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      });
      const text = await response.text();
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }
      return { response, parsed };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new EduPiApiError('timeout', '连接云端超时，请检查网络后重试。', 504);
      }
      throw new EduPiApiError('network_error', '无法连接云端服务，请检查网络。', 503);
    } finally {
      clearTimeout(timeoutId);
    }
  };

  let token = await getValidAccessToken(false);
  let attempt = await runOnce(token);
  if (attempt.response.status === 401) {
    token = await getValidAccessToken(true);
    attempt = await runOnce(token);
  }

  const { response, parsed } = attempt;
  if (!response.ok) {
    const errObj =
      parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const code =
      (typeof errObj?.code === 'string' && errObj.code) ||
      (typeof errObj?.error_code === 'string' && errObj.error_code) ||
      (response.status === 401 ? 'unauthorized' : 'server_error');
    const message =
      (typeof errObj?.error === 'string' && errObj.error) ||
      (typeof errObj?.message === 'string' && errObj.message) ||
      (typeof errObj?.msg === 'string' && errObj.msg) ||
      '服务请求未成功。';

    if (response.status === 401) {
      throw new EduPiApiError('unauthorized', '登录已过期，请重新登录。', 401);
    }
    if (response.status === 403 && code === 'workspace_forbidden') {
      throw new EduPiApiError('workspace_forbidden', '当前账号无权访问此工作区。', 403);
    }
    throw new EduPiApiError(code, message, response.status);
  }

  if (parsed === null) {
    throw new EduPiApiError('invalid_response', '云端返回的数据无法解析。', 502);
  }
  return parsed as T;
}

export async function fetchWorkspaces(): Promise<WorkspaceRecord[]> {
  const res = await fetchJson<{ ok: boolean; workspaces?: WorkspaceRecord[] }>(
    '/functions/v1/edupi-account',
    { method: 'GET' },
  );
  return Array.isArray(res.workspaces) ? res.workspaces : [];
}

export async function createCloudWorkspace(requestId = makeRequestId('mobile-ws')): Promise<string> {
  const res = await fetchJson<{ ok?: boolean; workspace_id?: string }>(
    '/functions/v1/edupi-account',
    {
      method: 'POST',
      idempotencyKey: requestId,
      body: {
        action: 'create_workspace',
        request_id: requestId,
        mode: 'cloud',
      },
    },
  );
  if (!res.workspace_id) {
    throw new EduPiApiError('invalid_response', '未能创建工作区。', 502);
  }
  return res.workspace_id;
}

export async function fetchMobileDashboard(workspaceId: string): Promise<MobileDashboardPayload> {
  const raw = await fetchJson<unknown>('/functions/v1/edupi-core-broker', {
    method: 'POST',
    workspaceId,
    body: { operation: 'mobile-dashboard' },
  });
  return assertMobileDashboardResponse(raw, workspaceId);
}

export async function fetchStudentEvents(
  workspaceId: string,
  options: {
    studentId?: string;
    kind?: 'learning' | 'interaction';
    query?: string;
    limit?: number;
    offset?: number;
  } = {},
): Promise<{ records: StudentEventRecord[]; total: number }> {
  const res = await fetchJson<{
    ok: boolean;
    records?: StudentEventRecord[];
    total?: number;
  }>('/functions/v1/edupi-student-events', {
    method: 'GET',
    workspaceId,
    query: {
      student_id: options.studentId,
      kind: options.kind,
      query: options.query,
      limit: options.limit ?? 50,
      offset: options.offset ?? 0,
    },
  });
  return {
    records: Array.isArray(res.records) ? res.records : [],
    total: typeof res.total === 'number' ? res.total : 0,
  };
}

export async function fetchWorkspaceResources(
  workspaceId: string,
  shelf: 'materials' | 'memories',
): Promise<ResourceItem[]> {
  if (shelf === 'materials') {
    return fetchJson<ResourceItem[]>('/rest/v1/materials', {
      method: 'GET',
      headers: { 'Accept-Profile': 'edupi' },
      query: {
        select: 'id:material_id,title,detail:subject',
        workspace_id: `eq.${workspaceId}`,
        deleted_at: 'is.null',
        intake_state: 'eq.accepted',
        order: 'updated_at.desc,material_id.asc',
        limit: 50,
      },
    });
  }
  return fetchJson<ResourceItem[]>('/rest/v1/memories', {
    method: 'GET',
    headers: { 'Accept-Profile': 'edupi' },
    query: {
      select: 'id:memory_id,title:content,detail:category',
      workspace_id: `eq.${workspaceId}`,
      deleted_at: 'is.null',
      state: 'eq.active',
      order: 'updated_at.desc,memory_id.asc',
      limit: 50,
    },
  });
}

export async function updateStudentEvent(
  workspaceId: string,
  params: {
    eventId: string;
    expectedRevision: number;
    summary?: string;
    topic?: string | null;
    observedOn?: string | null;
    requestId?: string;
  },
): Promise<{ ok: boolean; record?: StudentEventRecord }> {
  const reqId = params.requestId || makeRequestId('mobile-ev-upd');
  return fetchJson('/functions/v1/edupi-student-events', {
    method: 'POST',
    workspaceId,
    idempotencyKey: reqId,
    body: {
      action: 'update_event',
      event_id: params.eventId,
      expected_revision: params.expectedRevision,
      ...(params.summary !== undefined ? { summary: params.summary } : {}),
      ...(params.topic !== undefined ? { topic: params.topic } : {}),
      ...(params.observedOn !== undefined ? { observed_on: params.observedOn } : {}),
      request_id: reqId,
    },
  });
}

export async function deleteStudentEvent(
  workspaceId: string,
  params: {
    eventId: string;
    expectedRevision: number;
    requestId?: string;
  },
): Promise<{ ok: boolean }> {
  const reqId = params.requestId || makeRequestId('mobile-ev-del');
  return fetchJson('/functions/v1/edupi-student-events', {
    method: 'POST',
    workspaceId,
    idempotencyKey: reqId,
    body: {
      action: 'delete_event',
      event_id: params.eventId,
      expected_revision: params.expectedRevision,
      request_id: reqId,
    },
  });
}
