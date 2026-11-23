import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';
import type { StudentParentNote, TaskStage } from './types';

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
  desktop_session_id?: string | null;
  source_kind?: 'mobile' | 'desktop' | string;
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

export interface AiModelConfig {
  provider: string;
  base_url: string;
  model_id: string;
  has_custom_key: boolean;
  key_masked: string | null;
  system_prompt_extra: string;
  updated_at: string | null;
  server_default_available: boolean;
  server_default_label: string | null;
  active_source: 'workspace' | 'server_default' | null;
}

export interface ReminderRecord {
  reminder_id: string;
  task_id: string | null;
  session_id: string | null;
  title: string;
  body: string;
  due_at: string | null;
  dedupe_key: string;
  delivered_at: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

export interface ArtifactRecord {
  artifact_id: string;
  title: string;
  relative_path: string | null;
  task_id: string | null;
  session_id: string | null;
  origin: string;
  access: string;
  size_bytes: number | null;
  revision: number;
  artifact: Record<string, unknown>;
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
      String(err?.error || '云端服务暂时不可用。'),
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

export async function retryMobileChatTurn(workspaceId: string, messageId: string) {
  return chatFetch<{ ok: boolean; retried: boolean; message_id: string }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'retry_turn',
      message_id: messageId,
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

export async function renameChatSession(workspaceId: string, sessionId: string, title: string) {
  return chatFetch<{ ok: boolean; session_id: string; title: string }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'rename_session',
      session_id: sessionId,
      title: title.trim(),
    },
  });
}

export async function deleteChatSession(workspaceId: string, sessionId: string) {
  return chatFetch<{ ok: boolean; session_id: string; deleted: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'delete_session',
      session_id: sessionId,
    },
  });
}

export async function fetchAiModelConfig(workspaceId: string): Promise<AiModelConfig> {
  const res = await chatFetch<{ ok: boolean; config: AiModelConfig }>(workspaceId, {
    method: 'GET',
    query: { mode: 'ai_config' },
  });
  return res.config;
}

export async function saveAiModelConfig(
  workspaceId: string,
  params: {
    provider: string;
    baseUrl: string;
    modelId: string;
    apiKey?: string;
    clearApiKey?: boolean;
    systemPromptExtra?: string;
  },
) {
  return chatFetch<{
    ok: boolean;
    provider: string;
    base_url: string;
    model_id: string;
    has_custom_key: boolean;
    key_masked: string | null;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'save_ai_config',
      provider: params.provider,
      base_url: params.baseUrl.trim(),
      model_id: params.modelId.trim(),
      ...(params.apiKey !== undefined ? { api_key: params.apiKey } : {}),
      ...(params.clearApiKey ? { clear_api_key: true } : {}),
      ...(params.systemPromptExtra !== undefined
        ? { system_prompt_extra: params.systemPromptExtra }
        : {}),
    },
  });
}

export async function testAiModelConfig(
  workspaceId: string,
  params: { baseUrl?: string; modelId?: string; apiKey?: string } = {},
) {
  return chatFetch<{
    ok: boolean;
    model: string;
    latency_ms: number;
    reply_preview: string;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'test_ai_config',
      ...(params.baseUrl ? { base_url: params.baseUrl.trim() } : {}),
      ...(params.modelId ? { model_id: params.modelId.trim() } : {}),
      ...(params.apiKey ? { api_key: params.apiKey.trim() } : {}),
    },
  });
}

export async function fetchRemindersList(workspaceId: string): Promise<ReminderRecord[]> {
  const res = await chatFetch<{ ok: boolean; reminders?: ReminderRecord[] }>(workspaceId, {
    method: 'GET',
    query: { mode: 'reminders' },
  });
  return Array.isArray(res.reminders) ? res.reminders : [];
}

export async function ackReminder(
  workspaceId: string,
  reminderId: string,
  acknowledged = true,
) {
  return chatFetch<{ ok: boolean; reminder_id: string; acknowledged: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'ack_reminder',
      reminder_id: reminderId,
      acknowledged,
    },
  });
}

export async function deleteReminder(workspaceId: string, reminderId: string) {
  return chatFetch<{ ok: boolean; reminder_id: string; deleted: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'delete_reminder',
      reminder_id: reminderId,
    },
  });
}

export async function fetchArtifactsList(
  workspaceId: string,
  taskId?: string,
): Promise<ArtifactRecord[]> {
  const res = await chatFetch<{ ok: boolean; artifacts?: ArtifactRecord[] }>(workspaceId, {
    method: 'GET',
    query: { mode: 'artifacts', task_id: taskId },
  });
  return Array.isArray(res.artifacts) ? res.artifacts : [];
}

export async function updateTaskFields(
  workspaceId: string,
  params: {
    taskId: string;
    expectedRevision: number;
    title?: string;
    dueDate?: string;
    note?: string;
    stage?: TaskStage;
  },
) {
  return chatFetch<{ ok: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'update_task',
      task_id: params.taskId,
      expected_revision: params.expectedRevision,
      ...(params.title !== undefined ? { title: params.title } : {}),
      ...(params.dueDate !== undefined ? { due_date: params.dueDate } : {}),
      ...(params.note !== undefined ? { note: params.note } : {}),
      ...(params.stage !== undefined ? { stage: params.stage } : {}),
    },
  });
}

export async function deleteTaskSoft(
  workspaceId: string,
  params: { taskId: string; expectedRevision?: number },
) {
  return chatFetch<{ ok: boolean; deleted: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'delete_task',
      task_id: params.taskId,
      ...(params.expectedRevision !== undefined
        ? { expected_revision: params.expectedRevision }
        : {}),
    },
  });
}

export async function updateScheduleItem(
  workspaceId: string,
  params: {
    inputId: string;
    inputKind: 'timetable' | 'calendar';
    payload: Record<string, unknown>;
  },
) {
  return chatFetch<{ ok: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'update_schedule_item',
      input_id: params.inputId,
      input_kind: params.inputKind,
      payload: params.payload,
    },
  });
}

export async function deleteScheduleItem(workspaceId: string, inputId: string) {
  return chatFetch<{ ok: boolean; deleted: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'delete_schedule_item',
      input_id: inputId,
    },
  });
}

export async function updateStudentProfile(
  workspaceId: string,
  params: {
    studentId: string;
    expectedRevision?: number;
    name?: string;
    className?: string;
    traits?: string[];
    parentNotes?: StudentParentNote[];
  },
) {
  return chatFetch<{ ok: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'update_student_profile',
      student_id: params.studentId,
      ...(params.expectedRevision !== undefined
        ? { expected_revision: params.expectedRevision }
        : {}),
      ...(params.name !== undefined ? { name: params.name } : {}),
      ...(params.className !== undefined ? { class_name: params.className } : {}),
      ...(params.traits !== undefined ? { traits: params.traits } : {}),
      ...(params.parentNotes !== undefined ? { parent_notes: params.parentNotes } : {}),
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
