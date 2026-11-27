import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';
import type { StudentParentNote, TaskStage } from './types';

export type ToolPreset = 'full' | 'teaching_only' | 'none';
export type ThinkingLevel = 'off' | 'low' | 'medium' | 'high';
export type ExecutionTarget = 'auto' | 'cloud' | 'desktop';

export interface ChatAttachmentPayload {
  kind: 'image' | 'file';
  name: string;
  mime_type: string;
  data_url?: string;
  text_content?: string;
  size_bytes?: number;
}

export interface ChatRuntimeSummary {
  desktop_online: boolean;
  desktop_label?: string | null;
  cloud_online: boolean;
  execution_target?: ExecutionTarget;
  thinking_level?: ThinkingLevel;
  active_runner_kind: 'desktop' | 'cloud' | null;
  active_runner_label: string | null;
}

export interface HarnessToolMeta {
  name: string;
  label: string;
  category?: string;
  scope?: string;
  description?: string;
}

export interface WslhHarnessToolMeta {
  name: string;
  label: string;
  mode: 'read' | 'propose_write';
  category: string;
  description: string;
}

export interface DesktopOnlyToolMeta {
  name: string;
  label: string;
  reason: string;
}

export interface WorkspaceSkillRecord {
  skill_id: string;
  name: string;
  description: string;
  content: string;
  source: 'builtin' | 'custom' | 'desktop_sync' | string;
  enabled: boolean;
  updated_at?: string;
}

export interface WorkspaceMcpServerRecord {
  server_id: string;
  name: string;
  transport: 'http' | 'stdio_desktop_only' | string;
  url: string | null;
  enabled: boolean;
  header_keys: string[];
  has_headers: boolean;
  cached_tools: { name: string; description?: string }[];
  tool_count: number;
  last_error: string | null;
  last_synced_at: string | null;
  source: 'preset' | 'custom' | 'desktop_sync' | string;
}

export interface HarnessState {
  tool_preset: ToolPreset;
  thinking_level: ThinkingLevel;
  execution_target: ExecutionTarget;
  builtin_tools: HarnessToolMeta[];
  wslh_tools?: WslhHarnessToolMeta[];
  desktop_only_tools: DesktopOnlyToolMeta[];
  skills: WorkspaceSkillRecord[];
  mcp_servers: WorkspaceMcpServerRecord[];
  runtime: ChatRuntimeSummary;
}

export interface MobileChatSession {
  session_id: string;
  title: string;
  linked_task_id: string | null;
  desktop_session_id?: string | null;
  source_kind?: 'mobile' | 'desktop' | string;
  status: 'idle' | 'running' | string;
  is_running?: boolean;
  active_tool_name?: string | null;
  last_message_preview: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActiveBackgroundRun {
  message_id: string;
  session_id: string;
  session_title: string;
  status: 'queued' | 'streaming' | string;
  tool_name: string | null;
  tool_status: string | null;
  runner_kind: string | null;
  started_at: string;
  updated_at: string;
}

export interface RecentlyCompletedRun {
  message_id: string;
  session_id: string;
  session_title: string;
  file_name: string | null;
  completed_at: string;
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

export interface SavedAiProviderProfile {
  base_url: string | null;
  model_id: string | null;
  has_key: boolean;
  key_masked: string | null;
  updated_at: string | null;
}

export interface AiModelConfig {
  provider: string;
  base_url: string;
  model_id: string;
  tool_preset?: ToolPreset;
  thinking_level?: ThinkingLevel;
  execution_target?: ExecutionTarget;
  has_custom_key: boolean;
  key_masked: string | null;
  saved_profiles?: Record<string, SavedAiProviderProfile>;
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
  storage_object_key?: string | null;
  task_id: string | null;
  session_id: string | null;
  origin: string;
  access: string;
  size_bytes: number | null;
  revision: number;
  artifact: Record<string, unknown>;
  updated_at: string;
}

export type L4Domain =
  | 'safety'
  | 'g1_prep'
  | 'g2_followup'
  | 'g3_admin'
  | 'g4_reflection'
  | 'g5_parent';

export type L4Action = 'act' | 'escalate' | 'ask' | 'defer' | 'abstain';

export type L4OpportunityState =
  | 'act_draft_ready'
  | 'escalated'
  | 'ask'
  | 'deferred'
  | 'abstained'
  | 'accepted'
  | 'snoozed'
  | 'dismissed'
  | 'resolved';

export interface L4PriorityVector {
  urgency: number;
  impact: number;
  evidenceQuality: number;
  risk: number;
  interruptionCost: number;
  computeCost: number;
  score: number;
}

export interface L4PolicyConfig {
  enabled: boolean;
  temperatureThreshold: number;
  dailyModelBudget: number;
  quietHoursEnabled: boolean;
  domains: {
    g1_prep: boolean;
    g2_followup: boolean;
    g3_admin: boolean;
    g4_reflection: boolean;
    g5_parent: boolean;
  };
  usageDate: string;
  usedModelCallsToday: number;
  lastScanAt: string | null;
  lastDreamAt: string | null;
  recentDismissalsByDomain: Record<string, number>;
}

export interface L4OpportunityRecord {
  work_case_id: string;
  case_key: string;
  domain: L4Domain;
  title: string;
  summary: string;
  partner_summary: string;
  question: string;
  action: L4Action;
  state: L4OpportunityState;
  priority: L4PriorityVector;
  llm_urgency: number | null;
  llm_reason: string | null;
  evidence_ids: string[];
  student_names: string[];
  artifact_id: string | null;
  task_id: string | null;
  next_wakeup_at: string | null;
  snooze_until: string | null;
  fingerprint: string;
  requires_teacher_review: true;
  external_send: false;
  updated_at: string;
}

export interface L4SubconsciousSignal {
  memory_id: string;
  content: string;
  signal_type: string;
  related: string[];
  student_names: string[];
  strength: number;
  evidence_ids: string[];
  first_seen_at: string;
  last_seen_at: string;
}

export interface L4SubconsciousInsight {
  memory_id: string;
  content: string;
  evidence_ids: string[];
  confidence: number;
  status: 'brewing' | 'surfaced' | 'accepted' | 'dismissed';
  related: string[];
  created_at: string;
  surfaced_at?: string | null;
}

export interface L4CockpitPayload {
  policy: L4PolicyConfig;
  budget_summary: {
    used: number;
    max: number;
    remaining: number;
    usage_date: string;
  };
  opportunities: L4OpportunityRecord[];
  surfaced_insights: L4SubconsciousInsight[];
  brewing_insights: L4SubconsciousInsight[];
  signals: L4SubconsciousSignal[];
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
    extraHeaders?: Record<string, string>;
    timeoutMs?: number;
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

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutMs = options.timeoutMs ?? 40_000;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      method: options.method || (options.body ? 'POST' : 'GET'),
      headers: {
        Accept: 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        'x-edupi-workspace-id': workspaceId,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.extraHeaders || {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new EduPiApiError('timeout', '请求超时，请检查网络或重试。', 408);
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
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
    thinkingLevel?: ThinkingLevel;
    executionTarget?: ExecutionTarget;
    steerMessageId?: string | null;
    attachments?: ChatAttachmentPayload[];
    wslhSessionToken?: string | null;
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
    extraHeaders: params.wslhSessionToken
      ? { 'x-wslh-session-token': params.wslhSessionToken }
      : undefined,
    body: {
      action: 'send_message',
      content: params.content.trim(),
      ...(params.sessionId ? { session_id: params.sessionId } : {}),
      ...(params.linkedTaskId ? { linked_task_id: params.linkedTaskId } : {}),
      ...(params.title ? { title: params.title } : {}),
      ...(params.thinkingLevel ? { thinking_level: params.thinkingLevel } : {}),
      ...(params.executionTarget ? { execution_target: params.executionTarget } : {}),
      ...(params.steerMessageId ? { steer_message_id: params.steerMessageId } : {}),
      ...(params.attachments && params.attachments.length > 0
        ? { attachments: params.attachments }
        : {}),
      request_id: reqId,
    },
  });
}

export async function fetchHarnessState(workspaceId: string): Promise<HarnessState> {
  const res = await chatFetch<{ ok: boolean; harness: HarnessState }>(workspaceId, {
    method: 'GET',
    query: { mode: 'harness' },
  });
  return res.harness;
}

export async function setToolPreset(workspaceId: string, toolPreset: ToolPreset) {
  return chatFetch<{ ok: boolean; tool_preset: ToolPreset }>(workspaceId, {
    method: 'POST',
    body: { action: 'set_tool_preset', tool_preset: toolPreset },
  });
}

export async function setThinkingLevel(workspaceId: string, thinkingLevel: ThinkingLevel) {
  return chatFetch<{ ok: boolean; thinking_level: ThinkingLevel }>(workspaceId, {
    method: 'POST',
    body: { action: 'set_thinking_level', thinking_level: thinkingLevel },
  });
}

export async function setExecutionTarget(workspaceId: string, executionTarget: ExecutionTarget) {
  return chatFetch<{ ok: boolean; execution_target: ExecutionTarget; runtime: ChatRuntimeSummary }>(
    workspaceId,
    {
      method: 'POST',
      body: { action: 'set_execution_target', execution_target: executionTarget },
    },
  );
}

export async function upsertWorkspaceSkill(
  workspaceId: string,
  params: {
    skillId?: string;
    name: string;
    description: string;
    content: string;
    enabled?: boolean;
  },
) {
  return chatFetch<{ ok: boolean; skill: WorkspaceSkillRecord }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'upsert_skill',
      ...(params.skillId ? { skill_id: params.skillId } : {}),
      name: params.name.trim(),
      description: params.description.trim(),
      content: params.content.trim(),
      enabled: params.enabled !== false,
    },
  });
}

export async function toggleWorkspaceSkill(
  workspaceId: string,
  skillId: string,
  enabled: boolean,
) {
  return chatFetch<{ ok: boolean; skill_id: string; enabled: boolean }>(workspaceId, {
    method: 'POST',
    body: { action: 'toggle_skill', skill_id: skillId, enabled },
  });
}

export async function deleteWorkspaceSkill(workspaceId: string, skillId: string) {
  return chatFetch<{ ok: boolean; skill_id: string; deleted: boolean }>(workspaceId, {
    method: 'POST',
    body: { action: 'delete_skill', skill_id: skillId },
  });
}

export async function upsertWorkspaceMcpServer(
  workspaceId: string,
  params: {
    serverId?: string;
    name: string;
    url: string;
    bearerToken?: string;
    clearHeaders?: boolean;
    source?: 'preset' | 'custom';
    discover?: boolean;
  },
) {
  return chatFetch<{ ok: boolean; server: WorkspaceMcpServerRecord }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'upsert_mcp_server',
      ...(params.serverId ? { server_id: params.serverId } : {}),
      name: params.name.trim(),
      transport: 'http',
      url: params.url.trim(),
      ...(params.bearerToken ? { bearer_token: params.bearerToken.trim() } : {}),
      ...(params.clearHeaders ? { clear_headers: true } : {}),
      source: params.source || 'custom',
      discover: params.discover !== false,
    },
  });
}

export async function discoverWorkspaceMcpTools(workspaceId: string, serverId: string) {
  return chatFetch<{
    ok: boolean;
    tool_count: number;
    server: WorkspaceMcpServerRecord | null;
  }>(workspaceId, {
    method: 'POST',
    body: { action: 'discover_mcp_tools', server_id: serverId },
  });
}

export async function toggleWorkspaceMcpServer(
  workspaceId: string,
  serverId: string,
  enabled: boolean,
) {
  return chatFetch<{ ok: boolean; server_id: string; enabled: boolean }>(workspaceId, {
    method: 'POST',
    body: { action: 'toggle_mcp_server', server_id: serverId, enabled },
  });
}

export async function deleteWorkspaceMcpServer(workspaceId: string, serverId: string) {
  return chatFetch<{ ok: boolean; server_id: string; deleted: boolean }>(workspaceId, {
    method: 'POST',
    body: { action: 'delete_mcp_server', server_id: serverId },
  });
}

export async function retryMobileChatTurn(
  workspaceId: string,
  messageId: string,
  wslhSessionToken?: string | null,
) {
  return chatFetch<{ ok: boolean; retried: boolean; message_id: string }>(workspaceId, {
    method: 'POST',
    extraHeaders: wslhSessionToken ? { 'x-wslh-session-token': wslhSessionToken } : undefined,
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

export async function compactChatSession(workspaceId: string, sessionId: string) {
  return chatFetch<{
    ok: boolean;
    compacted: boolean;
    compressed_count?: number;
    kept_count?: number;
    reason?: string;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'compact_session',
      session_id: sessionId,
    },
  });
}

export async function forkChatSession(
  workspaceId: string,
  sessionId: string,
  upToMessageId?: string | null,
) {
  return chatFetch<{
    ok: boolean;
    session: MobileChatSession;
    copied_count: number;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'fork_session',
      session_id: sessionId,
      ...(upToMessageId ? { up_to_message_id: upToMessageId } : {}),
    },
  });
}

export interface TeachingPriorityItem {
  memory_id: string;
  content: string;
  subject: string;
  class_name: string;
  topic: string;
  note: string;
  week_label: string;
  done: boolean;
  updated_at: string;
}

export interface LessonReflectionItem {
  memory_id: string;
  content: string;
  subject: string;
  class_name: string;
  topic: string;
  pace: string;
  mastery: string;
  note: string;
  reflected_on: string;
  updated_at: string;
}

export async function fetchTeachingNotes(workspaceId: string): Promise<{
  priorities: TeachingPriorityItem[];
  reflections: LessonReflectionItem[];
}> {
  const res = await chatFetch<{
    ok: boolean;
    priorities?: TeachingPriorityItem[];
    reflections?: LessonReflectionItem[];
  }>(workspaceId, {
    method: 'GET',
    query: { mode: 'teaching_notes' },
  });
  return {
    priorities: Array.isArray(res.priorities) ? res.priorities : [],
    reflections: Array.isArray(res.reflections) ? res.reflections : [],
  };
}

export async function saveTeachingPriority(
  workspaceId: string,
  params: { subject?: string; className?: string; topic: string; note?: string },
) {
  return chatFetch<{ ok: boolean; memory_id: string }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'save_teaching_note',
      kind: 'teaching_priority',
      subject: params.subject?.trim() || '教学',
      class_name: params.className?.trim() || '',
      topic: params.topic.trim(),
      note: params.note?.trim() || '',
    },
  });
}

export async function saveLessonReflection(
  workspaceId: string,
  params: {
    subject?: string;
    className?: string;
    topic?: string;
    pace: string;
    mastery: string;
    note?: string;
  },
) {
  return chatFetch<{ ok: boolean; memory_id: string }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'save_teaching_note',
      kind: 'lesson_reflection',
      subject: params.subject?.trim() || '教学',
      class_name: params.className?.trim() || '',
      topic: params.topic?.trim() || '',
      pace: params.pace,
      mastery: params.mastery,
      note: params.note?.trim() || '',
    },
  });
}

export async function toggleTeachingPriority(
  workspaceId: string,
  memoryId: string,
  done?: boolean,
) {
  return chatFetch<{ ok: boolean; memory_id: string; done: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'toggle_teaching_priority',
      memory_id: memoryId,
      ...(typeof done === 'boolean' ? { done } : {}),
    },
  });
}

export async function deleteTeachingNote(workspaceId: string, memoryId: string) {
  return chatFetch<{ ok: boolean; memory_id: string; deleted: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'delete_teaching_note',
      memory_id: memoryId,
    },
  });
}

export async function runServerL4ProactiveScan(
  workspaceId: string,
  opts: { generatePrepDraft?: boolean } = {},
) {
  return chatFetch<{
    ok: boolean;
    evaluated: number;
    surfaced?: number;
    created_reminders: number;
    prep_draft_created: boolean;
    used_model_calls?: number;
    daily_budget?: number;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'run_l4_proactive_scan',
      generate_prep_draft: opts.generatePrepDraft === true,
    },
  });
}

export async function fetchL4Cockpit(workspaceId: string): Promise<L4CockpitPayload> {
  return chatFetch<L4CockpitPayload & { ok: boolean }>(workspaceId, {
    method: 'GET',
    query: { mode: 'l4_cockpit' },
  });
}

export async function saveL4Policy(
  workspaceId: string,
  params: {
    enabled?: boolean;
    temperatureThreshold?: number;
    dailyModelBudget?: number;
    quietHoursEnabled?: boolean;
    domains?: Partial<L4PolicyConfig['domains']>;
  },
) {
  const res = await chatFetch<{ ok: boolean; policy: L4PolicyConfig }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'save_l4_policy',
      ...(typeof params.enabled === 'boolean' ? { enabled: params.enabled } : {}),
      ...(typeof params.temperatureThreshold === 'number'
        ? { temperature_threshold: params.temperatureThreshold }
        : {}),
      ...(typeof params.dailyModelBudget === 'number'
        ? { daily_model_budget: params.dailyModelBudget }
        : {}),
      ...(typeof params.quietHoursEnabled === 'boolean'
        ? { quiet_hours_enabled: params.quietHoursEnabled }
        : {}),
      ...(params.domains ? { domains: params.domains } : {}),
    },
  });
  return res.policy;
}

export async function submitL4OpportunityFeedback(
  workspaceId: string,
  params: {
    workCaseId: string;
    feedback: 'accept' | 'snooze' | 'dismiss' | 'resolve';
    snoozeHours?: number;
  },
) {
  return chatFetch<{
    ok: boolean;
    work_case_id: string;
    state: L4OpportunityState;
    snooze_until: string | null;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'l4_opportunity_feedback',
      work_case_id: params.workCaseId,
      feedback: params.feedback,
      ...(typeof params.snoozeHours === 'number' ? { snooze_hours: params.snoozeHours } : {}),
    },
  });
}

export async function submitL4InsightFeedback(
  workspaceId: string,
  params: {
    memoryId: string;
    feedback: 'accept' | 'dismiss';
  },
) {
  return chatFetch<{ ok: boolean; memory_id: string; status: string }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'l4_insight_feedback',
      memory_id: params.memoryId,
      feedback: params.feedback,
    },
  });
}

export async function runL4Dream(workspaceId: string) {
  return chatFetch<{
    ok: boolean;
    new_insights: number;
    surfaced_insights: number;
    used_model_calls: number;
    daily_budget: number;
    ran_at: string;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'run_l4_dream',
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
  params: { provider?: string; baseUrl?: string; modelId?: string; apiKey?: string } = {},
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
      ...(params.provider ? { provider: params.provider } : {}),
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

// ============================================================================
// China Ecosystem Connectors (Feishu / DingTalk / WeCom / flomo / Yuque / AMap / WPS / IMA / Notion)
// ============================================================================
export type ChinaConnectorCategory = 'collab' | 'notes' | 'docs' | 'campus';

export interface ChinaConnectorFieldSpec {
  key: string;
  label: string;
  placeholder: string;
  required: boolean;
  secret: boolean;
  helper?: string;
}

export interface ChinaConnectorRecord {
  connector_id: string;
  name: string;
  subtitle: string;
  category: ChinaConnectorCategory;
  category_label: string;
  icon: string;
  auth_mode: 'webhook' | 'api_key' | 'app_credentials' | 'mcp_bridge';
  mcp_bridge?: boolean;
  supports_read: boolean;
  supports_send: boolean;
  capabilities: string[];
  setup_hint: string;
  doc_url: string;
  fields: ChinaConnectorFieldSpec[];
  configured: boolean;
  enabled: boolean;
  masked_fields: Record<string, string>;
  has_fields: Record<string, boolean>;
  last_status: string | null;
  last_error: string | null;
  last_tested_at: string | null;
  meta: Record<string, unknown>;
}

export interface DesktopExtendedConnector {
  id: string;
  name: string;
  desc: string;
  status_hint: string;
}

export interface WorkspaceConnectorsPayload {
  connectors: ChinaConnectorRecord[];
  connected_count: number;
  desktop_extended: DesktopExtendedConnector[];
  desktop_online: boolean;
}

export async function fetchWorkspaceConnectors(
  workspaceId: string,
): Promise<WorkspaceConnectorsPayload> {
  const res = await chatFetch<{
    ok: boolean;
    connectors?: ChinaConnectorRecord[];
    connected_count?: number;
    desktop_extended?: DesktopExtendedConnector[];
    desktop_online?: boolean;
  }>(workspaceId, {
    method: 'GET',
    query: { mode: 'connectors' },
  });
  return {
    connectors: Array.isArray(res.connectors) ? res.connectors : [],
    connected_count: typeof res.connected_count === 'number' ? res.connected_count : 0,
    desktop_extended: Array.isArray(res.desktop_extended) ? res.desktop_extended : [],
    desktop_online: Boolean(res.desktop_online),
  };
}

export async function upsertWorkspaceConnector(
  workspaceId: string,
  params: {
    connectorId: string;
    credentials: Record<string, string>;
    enabled?: boolean;
    test?: boolean;
    sendTestMessage?: boolean;
  },
) {
  return chatFetch<{
    ok: boolean;
    connector: ChinaConnectorRecord;
    test_summary: string | null;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'upsert_connector',
      connector_id: params.connectorId,
      credentials: params.credentials,
      enabled: params.enabled !== false,
      test: params.test !== false,
      send_test_message: params.sendTestMessage === true,
    },
  });
}

export async function testWorkspaceConnector(
  workspaceId: string,
  connectorId: string,
  opts?: { sendTestMessage?: boolean },
) {
  return chatFetch<{ ok: boolean; summary: string }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'test_connector',
      connector_id: connectorId,
      send_test_message: opts?.sendTestMessage === true,
    },
  });
}

export async function toggleWorkspaceConnector(
  workspaceId: string,
  connectorId: string,
  enabled: boolean,
) {
  return chatFetch<{ ok: boolean; connector_id: string; enabled: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'toggle_connector',
      connector_id: connectorId,
      enabled,
    },
  });
}

export async function deleteWorkspaceConnector(workspaceId: string, connectorId: string) {
  return chatFetch<{ ok: boolean; connector_id: string; deleted: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'delete_connector',
      connector_id: connectorId,
    },
  });
}

export async function executeWorkspaceConnectorAction(
  workspaceId: string,
  params: {
    connectorId: string;
    title?: string;
    content: string;
    repo?: string;
  },
) {
  return chatFetch<{
    ok: boolean;
    summary: string;
    receipt?: Record<string, unknown>;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'execute_connector_action',
      connector_id: params.connectorId,
      ...(params.title ? { title: params.title } : {}),
      content: params.content,
      ...(params.repo ? { repo: params.repo } : {}),
    },
  });
}

// ============================================================================
// Smart Calendar Import & 3-Layer Cross-Time Dedup/Merge Pipeline
// ============================================================================
export interface CalendarImportCandidate {
  name: string;
  date: string;
  end_date: string | null;
  week_number: number | null;
  type: string;
  location: string | null;
  notes: string | null;
  relevance: 'high' | 'normal' | 'low';
  relevance_reason: string | null;
  is_deliverable: boolean;
  deliverable_tier: 'heavy' | 'medium' | 'light' | 'none';
  lead_time_days: number;
  deliverable_artifact_hint: string | null;
  prep_checklist: string[];
  source_tag: string;
}

export interface CalendarImportDiffItem {
  temp_id: string;
  action: 'create_new' | 'update_existing' | 'skip_duplicate';
  change_kind: 'new' | 'rescheduled' | 'enriched' | 'duplicate';
  selected: boolean;
  candidate: CalendarImportCandidate;
  dedupe_key: string;
  matched_input_id: string | null;
  matched_existing_name: string | null;
  previous_date: string | null;
  similarity: number;
  reason: string;
  merged_payload: Record<string, unknown>;
}

export interface CalendarImportParseResponse {
  ok: boolean;
  source_tag: string;
  detected_semester_start: string | null;
  ai_summary: string;
  model_used: string;
  diff: {
    total: number;
    create_count: number;
    update_count: number;
    skip_count: number;
    deliverable_count: number;
    items: CalendarImportDiffItem[];
  };
}

export async function parseCalendarImport(
  workspaceId: string,
  params: {
    rawText?: string;
    imageDataUrl?: string;
    fileBase64?: string;
    fileName?: string;
    sourceTag?: string;
    semesterStartDate?: string;
    teacherRoleHint?: string;
  },
): Promise<CalendarImportParseResponse> {
  return chatFetch<CalendarImportParseResponse>(workspaceId, {
    method: 'POST',
    body: {
      action: 'parse_calendar_import',
      raw_text: params.rawText || undefined,
      image_data_url: params.imageDataUrl || undefined,
      file_base64: params.fileBase64 || undefined,
      file_name: params.fileName || undefined,
      source_tag: params.sourceTag || undefined,
      semester_start_date: params.semesterStartDate || undefined,
      teacher_role_hint: params.teacherRoleHint || undefined,
    },
  });
}

export async function commitCalendarImport(
  workspaceId: string,
  params: {
    items: CalendarImportDiffItem[];
    autoCreateTasks?: boolean;
    triggerPreDelivery?: boolean;
  },
) {
  return chatFetch<{
    ok: boolean;
    created: number;
    updated: number;
    skipped: number;
    created_tasks: number;
    touched_ids: string[];
    pre_delivery_triggered: boolean;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'commit_calendar_import',
      items: params.items,
      auto_create_tasks: params.autoCreateTasks !== false,
      trigger_pre_delivery: params.triggerPreDelivery !== false,
    },
  });
}

// ============================================================================
// OpenMausBot-Style Voice Call & Alibaba Cloud Qwen Audio (TTS + ASR + Realtime)
// ============================================================================
export interface QwenVoiceOption {
  id: string;
  label: string;
  desc: string;
}

export interface VoiceConfigResponse {
  ok: boolean;
  configured: boolean;
  tts_model: string | null;
  realtime_model: string | null;
  default_voice: string;
  voices: QwenVoiceOption[];
}

export async function fetchVoiceConfig(workspaceId: string): Promise<VoiceConfigResponse> {
  return chatFetch<VoiceConfigResponse>(workspaceId, {
    method: 'POST',
    body: { action: 'voice_config' },
  });
}

export async function synthesizeVoiceTts(
  workspaceId: string,
  params: { text: string; voice?: string; rate?: number; skipRewrite?: boolean },
) {
  return chatFetch<{
    ok: boolean;
    audio_base64: string;
    mime: string;
    spoken_text: string;
    model: string;
    voice: string;
    bytes: number;
  }>(workspaceId, {
    method: 'POST',
    timeoutMs: 32_000,
    body: {
      action: 'voice_tts',
      text: params.text,
      voice: params.voice,
      rate: params.rate,
      skip_rewrite: params.skipRewrite === true,
    },
  });
}

export async function transcribeVoiceAsr(workspaceId: string, audioBase64: string) {
  return chatFetch<{ ok: boolean; transcript: string; model: string }>(workspaceId, {
    method: 'POST',
    timeoutMs: 32_000,
    body: {
      action: 'voice_asr',
      audio_base64: audioBase64,
    },
  });
}

export async function runVoiceRealtimeTurn(
  workspaceId: string,
  params: {
    audioBase64?: string | null;
    text?: string | null;
    voice?: string;
    sessionId?: string | null;
    history?: { role: 'user' | 'assistant'; text: string }[];
  },
) {
  return chatFetch<{
    ok: boolean;
    user_transcript: string;
    assistant_text: string;
    audio_base64: string | null;
    mime: string | null;
    model: string;
    voice: string;
  }>(workspaceId, {
    method: 'POST',
    timeoutMs: 35_000,
    body: {
      action: 'voice_realtime_turn',
      audio_base64: params.audioBase64 || undefined,
      text: params.text || undefined,
      voice: params.voice,
      session_id: params.sessionId || undefined,
      history: params.history,
    },
  });
}

export async function fetchApnsDiagnostics(workspaceId: string) {
  return chatFetch<{
    ok: boolean;
    configured: boolean;
    key_id: string | null;
    team_id: string;
    bundle_id: string;
    registered_tokens: number;
    apns_tokens: number;
  }>(workspaceId, {
    method: 'POST',
    body: { action: 'test_apns_config' },
  });
}

export async function signMaterialFile(workspaceId: string, storagePath: string) {
  return chatFetch<{
    ok: boolean;
    signed_url: string;
    storage_path: string;
  }>(workspaceId, {
    method: 'POST',
    body: { action: 'sign_material_file', storage_path: storagePath },
  });
}

export async function parseUploadedAttachment(
  workspaceId: string,
  fileName: string,
  contentBase64: string,
) {
  return chatFetch<{
    ok: boolean;
    file_name: string;
    format: string;
    units_count: number;
    char_count: number;
    truncated: boolean;
    extracted_text: string;
  }>(workspaceId, {
    method: 'POST',
    timeoutMs: 30_000,
    body: {
      action: 'parse_attachment',
      file_name: fileName,
      content_base64: contentBase64,
    },
  });
}

// ============================================================================
// Active Background AI Runs (Global Floating Task Capsule)
// ============================================================================
export async function fetchActiveChatRuns(workspaceId: string): Promise<{
  runs: ActiveBackgroundRun[];
  recently_completed: RecentlyCompletedRun[];
}> {
  const res = await chatFetch<{
    ok: boolean;
    runs?: ActiveBackgroundRun[];
    recently_completed?: RecentlyCompletedRun[];
  }>(workspaceId, {
    method: 'GET',
    query: { mode: 'active_runs' },
    timeoutMs: 12_000,
  });
  return {
    runs: Array.isArray(res.runs) ? res.runs : [],
    recently_completed: Array.isArray(res.recently_completed) ? res.recently_completed : [],
  };
}

// ============================================================================
// Zhixue (智学网) Dual-Path Integration (Scheme A Cloud Pure-HTTP + Scheme B Desktop Sync)
// ============================================================================
export interface ZhixueSnapshotAnalytics {
  snapshot_key: string;
  source: 'cloud' | 'desktop' | 'manual' | string;
  class_name: string;
  subject_name: string;
  month: string;
  synced_at: string;
  reports_count: number;
  students_count: number;
  avg_score_rate: number | null;
  tiers: {
    excellent_85_plus: number;
    good_70_84: number;
    pass_60_69: number;
    attention_under_60: number;
  };
  top_students: { name: string; rate: number; count: number }[];
  focus_students: { name: string; rate: number; count: number }[];
  weak_points: {
    title: string;
    topic: string;
    avgScoreRate: number | null;
    errorRate: number | null;
    lowCount: number;
    sampleStudents: string[];
  }[];
  recent_reports: {
    title: string;
    deployed_at: string | null;
    submit_num: number | null;
    total_num: number | null;
    avg_score: number | null;
  }[];
}

export interface ZhixueStatusPayload {
  connected: boolean;
  has_cloud_auth: boolean;
  has_token: boolean;
  has_cookies: boolean;
  desktop_online: boolean;
  last_status: string;
  last_error: string | null;
  last_tested_at: string | null;
  teacher_name: string | null;
  school_name: string | null;
  last_sync_summary: string | null;
  desktop_last_synced_at: string | null;
  available_classes: { classId: string; className: string }[];
  config: {
    class_name: string;
    class_id: string;
    school_id: string;
    subject_code: string;
    subject_name: string;
    phase_code: string;
    grade_code: string;
  };
  subjects: { code: string; name: string }[];
  phases: { code: string; name: string }[];
  snapshots: ZhixueSnapshotAnalytics[];
}

export async function fetchZhixueStatus(workspaceId: string): Promise<ZhixueStatusPayload> {
  const res = await chatFetch<{ ok: boolean; zhixue: ZhixueStatusPayload }>(workspaceId, {
    method: 'GET',
    query: { mode: 'zhixue' },
  });
  return res.zhixue;
}

export async function saveZhixueSession(
  workspaceId: string,
  params: {
    token?: string;
    cookieHeader?: string;
    className?: string;
    subjectCode?: string;
    phaseCode?: string;
    schoolId?: string;
    verify?: boolean;
  },
) {
  return chatFetch<{
    ok: boolean;
    connected: boolean;
    teacher_name: string | null;
    school_name: string | null;
    school_id: string | null;
  }>(workspaceId, {
    method: 'POST',
    timeoutMs: 25_000,
    body: {
      action: 'zhixue_save_session',
      ...(params.token ? { token: params.token } : {}),
      ...(params.cookieHeader ? { cookie_header: params.cookieHeader } : {}),
      ...(params.className ? { class_name: params.className } : {}),
      ...(params.subjectCode ? { subject_code: params.subjectCode } : {}),
      ...(params.phaseCode ? { phase_code: params.phaseCode } : {}),
      ...(params.schoolId ? { school_id: params.schoolId } : {}),
      verify: params.verify !== false,
    },
  });
}

export async function saveZhixueConfig(
  workspaceId: string,
  params: {
    className?: string;
    subjectCode?: string;
    phaseCode?: string;
    gradeCode?: string;
    classId?: string;
    schoolId?: string;
  },
) {
  return chatFetch<{ ok: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'zhixue_save_config',
      class_name: params.className ?? '',
      subject_code: params.subjectCode ?? '02',
      phase_code: params.phaseCode ?? '04',
      grade_code: params.gradeCode ?? '',
      class_id: params.classId ?? '',
      school_id: params.schoolId ?? '',
    },
  });
}

export async function syncZhixueCloud(
  workspaceId: string,
  params: {
    month?: string;
    className?: string;
    subjectCode?: string;
    phaseCode?: string;
    gradeCode?: string;
    classId?: string;
    schoolId?: string;
  } = {},
) {
  return chatFetch<{
    ok: boolean;
    snapshot: ZhixueSnapshotAnalytics;
    available_classes?: { classId: string; className: string }[];
  }>(workspaceId, {
    method: 'POST',
    timeoutMs: 60_000,
    body: {
      action: 'zhixue_sync',
      ...(params.month ? { month: params.month } : {}),
      ...(params.className ? { class_name: params.className } : {}),
      ...(params.subjectCode ? { subject_code: params.subjectCode } : {}),
      ...(params.phaseCode ? { phase_code: params.phaseCode } : {}),
      ...(params.gradeCode ? { grade_code: params.gradeCode } : {}),
      ...(params.classId ? { class_id: params.classId } : {}),
      ...(params.schoolId ? { school_id: params.schoolId } : {}),
    },
  });
}

export async function disconnectZhixue(workspaceId: string, clearSnapshots = false) {
  return chatFetch<{ ok: boolean; disconnected: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'zhixue_disconnect',
      clear_snapshots: clearSnapshots,
    },
  });
}

// ============================================================================
// Urgent Incoming Calls (M36 · WeChat/FaceTime-style AI Proactive Voice Call)
// ============================================================================

export type UrgentCallUrgency = 'critical' | 'urgent' | 'high';
export type UrgentCallCategory =
  | 'safety'
  | 'class_soon'
  | 'deadline'
  | 'zhixue_alert'
  | 'artifact_ready'
  | 'manual';
export type UrgentCallStatus =
  | 'scheduled'
  | 'ringing'
  | 'answered'
  | 'declined'
  | 'snoozed'
  | 'missed'
  | 'cancelled';

export interface UrgentCallRecord {
  call_id: string;
  workspace_id: string;
  created_by: string | null;
  urgency: UrgentCallUrgency;
  category: UrgentCallCategory;
  caller_name: string;
  title: string;
  briefing: string;
  session_id: string | null;
  task_id: string | null;
  dedupe_key: string | null;
  status: UrgentCallStatus;
  scheduled_for: string;
  ring_started_at: string | null;
  answered_at: string | null;
  ended_at: string | null;
  snoozed_until: string | null;
  pushed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface UrgentCallsPayload {
  active_ringing: UrgentCallRecord[];
  upcoming: UrgentCallRecord[];
  recent: UrgentCallRecord[];
}

export async function fetchUrgentCalls(workspaceId: string): Promise<UrgentCallsPayload> {
  const res = await chatFetch<{
    ok: boolean;
    active_ringing?: UrgentCallRecord[];
    upcoming?: UrgentCallRecord[];
    recent?: UrgentCallRecord[];
  }>(workspaceId, {
    method: 'GET',
    query: { mode: 'urgent_calls' },
  });
  return {
    active_ringing: Array.isArray(res.active_ringing) ? res.active_ringing : [],
    upcoming: Array.isArray(res.upcoming) ? res.upcoming : [],
    recent: Array.isArray(res.recent) ? res.recent : [],
  };
}

export async function triggerUrgentCall(
  workspaceId: string,
  params: {
    title: string;
    briefing: string;
    callerName?: string;
    urgency?: UrgentCallUrgency;
    category?: UrgentCallCategory;
    delaySeconds?: number;
    scheduledFor?: string;
    sessionId?: string | null;
    taskId?: string | null;
    dedupeKey?: string;
  },
) {
  return chatFetch<{
    ok: boolean;
    deduplicated: boolean;
    call: UrgentCallRecord;
    pushed_devices: number;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'trigger_urgent_call',
      title: params.title,
      briefing: params.briefing,
      ...(params.callerName ? { caller_name: params.callerName } : {}),
      ...(params.urgency ? { urgency: params.urgency } : {}),
      ...(params.category ? { category: params.category } : {}),
      ...(params.delaySeconds !== undefined ? { delay_seconds: params.delaySeconds } : {}),
      ...(params.scheduledFor ? { scheduled_for: params.scheduledFor } : {}),
      ...(params.sessionId ? { session_id: params.sessionId } : {}),
      ...(params.taskId ? { task_id: params.taskId } : {}),
      ...(params.dedupeKey ? { dedupe_key: params.dedupeKey } : {}),
    },
  });
}

export async function respondUrgentCall(
  workspaceId: string,
  params: {
    callId: string;
    decision: 'answer' | 'decline' | 'snooze' | 'cancel' | 'miss';
    snoozeMinutes?: number;
  },
) {
  return chatFetch<{ ok: boolean; call: UrgentCallRecord }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'respond_urgent_call',
      call_id: params.callId,
      decision: params.decision,
      ...(params.snoozeMinutes !== undefined ? { snooze_minutes: params.snoozeMinutes } : {}),
    },
  });
}
