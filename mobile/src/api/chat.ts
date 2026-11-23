import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';

export interface ChatRuntimeSummary {
  desktop_online: boolean;
  cloud_online: boolean;
  active_runner_kind: 'desktop' | 'cloud' | null;
  active_runner_label: string | null;
}

export interface MobileChatSession {
  session_id: string;
  title: string;
  linked_task_id: string | null;
  status: 'idle' | 'running' | string;
  last_message_preview: string | null;
  created_at: string;
  updated_at: string;
}

export interface MobileChatMessage {
  message_id: string;
  session_id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  tool_name: string | null;
  tool_status: string | null;
  status: 'queued' | 'streaming' | 'completed' | 'error' | 'cancelled';
  runner_kind: 'desktop' | 'cloud' | null;
  runner_id: string | null;
  error_message: string | null;
  seq?: number;
  created_at: string;
  updated_at: string;
}

function makeReqId(prefix: string): string {
  const r =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${r}`;
}

async function chatFetch<T>(
  workspaceId: string,
  options: {
    method?: 'GET' | 'POST';
    query?: Record<string, string | undefined>;
    body?: Record<string, unknown>;
  } = {},
): Promise<T> {
  const supabase = getSupabaseClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new EduPiApiError('unauthorized', '请先登录。', 401);

  const url = new URL(`${SUPABASE_URL}/functions/v1/edupi-mobile-chat`);
  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      if (v) url.searchParams.set(k, v);
    }
  }

  const res = await fetch(url.toString(), {
    method: options.method || (options.body ? 'POST' : 'GET'),
    headers: {
      Accept: 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'x-edupi-workspace-id': workspaceId,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const err = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    throw new EduPiApiError(
      String(err?.code || 'chat_error'),
      String(err?.error || '对话服务暂时不可用。'),
      res.status,
    );
  }
  return parsed as T;
}

export async function fetchChatSessions(workspaceId: string): Promise<{
  sessions: MobileChatSession[];
  runtime: ChatRuntimeSummary;
}> {
  const res = await chatFetch<{
    ok: boolean;
    sessions?: MobileChatSession[];
    runtime?: ChatRuntimeSummary;
  }>(workspaceId, { method: 'GET' });
  return {
    sessions: Array.isArray(res.sessions) ? res.sessions : [],
    runtime: res.runtime || {
      desktop_online: false,
      cloud_online: false,
      active_runner_kind: null,
      active_runner_label: null,
    },
  };
}

export async function fetchChatMessages(
  workspaceId: string,
  params: { sessionId?: string; taskId?: string },
): Promise<{
  session: MobileChatSession | null;
  messages: MobileChatMessage[];
  runtime: ChatRuntimeSummary;
}> {
  const res = await chatFetch<{
    ok: boolean;
    session?: MobileChatSession | null;
    messages?: MobileChatMessage[];
    runtime?: ChatRuntimeSummary;
  }>(workspaceId, {
    method: 'GET',
    query: {
      session_id: params.sessionId,
      task_id: params.taskId,
    },
  });
  return {
    session: res.session ?? null,
    messages: Array.isArray(res.messages) ? res.messages : [],
    runtime: res.runtime || {
      desktop_online: false,
      cloud_online: false,
      active_runner_kind: null,
      active_runner_label: null,
    },
  };
}

export async function sendMobileChatMessage(
  workspaceId: string,
  params: {
    content: string;
    sessionId?: string | null;
    linkedTaskId?: string | null;
    title?: string | null;
  },
): Promise<{
  session: MobileChatSession;
  user_message: MobileChatMessage;
  assistant_message: MobileChatMessage;
  runtime: ChatRuntimeSummary;
}> {
  const reqId = makeReqId('chat-turn');
  return chatFetch(workspaceId, {
    method: 'POST',
    body: {
      action: 'send_message',
      content: params.content.trim(),
      ...(params.sessionId ? { session_id: params.sessionId } : {}),
      ...(params.linkedTaskId ? { linked_task_id: params.linkedTaskId } : {}),
      ...(params.title ? { title: params.title } : {}),
      request_id: reqId,
    },
  });
}

export async function cancelMobileChatTurn(workspaceId: string, messageId: string) {
  return chatFetch<{ ok: boolean; cancelled: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'cancel_turn',
      message_id: messageId,
    },
  });
}

export async function registerMobilePushToken(
  workspaceId: string,
  params: {
    deviceToken: string;
    platform: 'ios' | 'android';
    tokenType?: 'expo' | 'apns' | 'fcm';
  },
) {
  return chatFetch<{ ok: boolean; registered: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'register_push_token',
      device_token: params.deviceToken,
      platform: params.platform,
      token_type: params.tokenType || 'expo',
    },
  });
}

export async function recordServerReminder(
  workspaceId: string,
  params: {
    taskId?: string | null;
    sessionId?: string | null;
    title: string;
    body: string;
    dueAt?: string | null;
    dedupeKey: string;
  },
) {
  return chatFetch<{ ok: boolean; deduplicated: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'schedule_reminder',
      task_id: params.taskId || undefined,
      session_id: params.sessionId || undefined,
      title: params.title,
      body: params.body,
      due_at: params.dueAt || undefined,
      dedupe_key: params.dedupeKey,
    },
  });
}
