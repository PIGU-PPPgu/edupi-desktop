import { File as ExpoFile, UploadType } from 'expo-file-system';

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
  source_storage_path?: string;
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

export interface WorkspaceQuotaSummary {
  workspace_id: string;
  is_owner: boolean;
  billing_tier: 'owner' | 'beta_byok' | 'beta_sponsored';
  require_byok: boolean;
  allow_server_default_llm: boolean;
  allow_server_default_image: boolean;
  voice_trial_limit: number;
  voice_calls_used: number;
  voice_daily_limit: number;
  voice_calls_today: number;
  voice_trial_remaining: number;
  invite_label: string | null;
}

export interface VoiceRealtimeCustomConfig {
  label: string | null;
  protocol: 'openai-ga' | 'openai-beta' | 'qwen-omni-native' | 'qwen-text-tts';
  ws_url: string;
  model_id: string;
  voice: string;
  has_api_key: boolean;
  api_key_masked: string | null;
  use_beta_header: boolean;
  updated_at: string | null;
}

export interface VoiceRealtimeConfig {
  active_provider: 'openai-mini' | 'openai-pro' | 'qwen' | 'custom';
  active_voice: string | null;
  custom: VoiceRealtimeCustomConfig | null;
  updated_at: string | null;
}

export interface VoiceModelConfigResponse {
  ok: boolean;
  voice_realtime: VoiceRealtimeConfig;
  has_voice_openai_key: boolean;
  voice_openai_key_masked: string | null;
  has_voice_qwen_key: boolean;
  voice_qwen_key_masked: string | null;
  encrypted_at_rest?: boolean;
  encryption_cipher?: string;
  quota?: WorkspaceQuotaSummary;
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
  has_voice_openai_key?: boolean;
  voice_openai_key_masked?: string | null;
  has_voice_qwen_key?: boolean;
  voice_qwen_key_masked?: string | null;
  voice_realtime?: VoiceRealtimeConfig | null;
  has_image_key?: boolean;
  image_key_masked?: string | null;
  encrypted_at_rest?: boolean;
  encryption_cipher?: string;
  system_prompt_extra: string;
  updated_at: string | null;
  server_default_available: boolean;
  server_default_label: string | null;
  active_source: 'workspace' | 'server_default' | null;
  quota?: WorkspaceQuotaSummary;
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

export type DeliverableCategory = 'teaching' | 'learning' | 'admin' | 'parent';

export type DeliverableTypeId =
  | 'study_guide'
  | 'lesson_plan'
  | 'mini_quiz'
  | 'ppt_deck'
  | 'student_followup'
  | 'lesson_review'
  | 'admin_report'
  | 'parent_message';

export type DeliverableDeliveryMode = 'auto_deliver' | 'ask_first' | 'remind_only';
export type DeliverableOutputFormat = 'markdown' | 'docx' | 'pptx';
export type CommunicationStyleMode = 'ultra_brief' | 'balanced' | 'detailed';

export interface DeliverablePolicyItem {
  mode: DeliverableDeliveryMode;
  outputFormat: DeliverableOutputFormat;
}

export type DeliverablePolicyMap = Record<DeliverableTypeId, DeliverablePolicyItem>;

export interface DeliverableStyleSpec {
  deliverable_type: DeliverableTypeId;
  memory_id: string;
  label: string;
  configured: boolean;
  summary: string;
  output_format: DeliverableOutputFormat;
  style_theme: string | null;
  layout_rules: string[];
  sections: string[];
  custom_notes: string;
  sample_material_id: string | null;
  source: 'chat_interview' | 'policy_sheet' | 'default';
  updated_at: string | null;
}

export interface DeliverableCatalogMeta {
  type: DeliverableTypeId;
  category: DeliverableCategory;
  categoryLabel: string;
  label: string;
  shortDesc: string;
  l4Domain: 'g1_prep' | 'g2_followup' | 'g3_admin' | 'g4_reflection' | 'g5_parent';
  allowedFormats: DeliverableOutputFormat[];
  defaultMode: DeliverableDeliveryMode;
  defaultFormat: DeliverableOutputFormat;
  supportsStyleInterview: boolean;
  draftOnlyGuard?: boolean;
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
  deliverablePolicies?: DeliverablePolicyMap;
  requireStyleBeforeAutoDeliver?: boolean;
  communicationStyle?: CommunicationStyleMode;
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
  deliverable_type?: DeliverableTypeId | null;
  output_format?: DeliverableOutputFormat | null;
  needs_style_interview?: boolean;
  file_card?: string | null;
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
  deliverable_specs?: DeliverableStyleSpec[];
  deliverable_catalog?: DeliverableCatalogMeta[];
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
    const isAbort =
      err instanceof Error &&
      (err.name === 'AbortError' ||
        /aborted|timed?\s*out/iu.test(err.message || ''));
    if (isAbort) {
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
    clientAppState?: Record<string, unknown> | null;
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
      ...(params.clientAppState ? { client_app_state: params.clientAppState } : {}),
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
  clientAppState?: Record<string, unknown> | null,
) {
  return chatFetch<{ ok: boolean; retried: boolean; message_id: string }>(workspaceId, {
    method: 'POST',
    extraHeaders: wslhSessionToken ? { 'x-wslh-session-token': wslhSessionToken } : undefined,
    body: {
      action: 'retry_turn',
      message_id: messageId,
      ...(clientAppState ? { client_app_state: clientAppState } : {}),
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
    deliverablePolicies?: Partial<DeliverablePolicyMap>;
    requireStyleBeforeAutoDeliver?: boolean;
    communicationStyle?: CommunicationStyleMode;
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
      ...(params.deliverablePolicies ? { deliverable_policies: params.deliverablePolicies } : {}),
      ...(typeof params.requireStyleBeforeAutoDeliver === 'boolean'
        ? { require_style_before_auto_deliver: params.requireStyleBeforeAutoDeliver }
        : {}),
      ...(params.communicationStyle ? { communication_style: params.communicationStyle } : {}),
    },
  });
  return res.policy;
}

export async function saveDeliverableSpecApi(
  workspaceId: string,
  params: {
    deliverableType: DeliverableTypeId;
    deliveryMode?: DeliverableDeliveryMode;
    outputFormat?: DeliverableOutputFormat;
    styleTheme?: string | null;
    sections?: string[];
    layoutRules?: string[];
    customNotes?: string;
    sampleMaterialId?: string | null;
    summary?: string;
    source?: 'chat_interview' | 'policy_sheet';
  },
) {
  return chatFetch<{ ok: boolean; spec: DeliverableStyleSpec; policy: L4PolicyConfig }>(
    workspaceId,
    {
      method: 'POST',
      body: {
        action: 'save_deliverable_spec',
        deliverable_type: params.deliverableType,
        ...(params.deliveryMode ? { delivery_mode: params.deliveryMode } : {}),
        ...(params.outputFormat ? { output_format: params.outputFormat } : {}),
        ...(params.styleTheme !== undefined ? { style_theme: params.styleTheme } : {}),
        ...(params.sections ? { sections: params.sections } : {}),
        ...(params.layoutRules ? { layout_rules: params.layoutRules } : {}),
        ...(params.customNotes !== undefined ? { custom_notes: params.customNotes } : {}),
        ...(params.sampleMaterialId !== undefined
          ? { sample_material_id: params.sampleMaterialId }
          : {}),
        ...(params.summary ? { summary: params.summary } : {}),
        source: params.source ?? 'policy_sheet',
      },
    },
  );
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
    voiceOpenAiApiKey?: string;
    clearVoiceOpenAiKey?: boolean;
    voiceQwenApiKey?: string;
    clearVoiceQwenKey?: boolean;
    imageApiKey?: string;
    clearImageKey?: boolean;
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
    has_voice_openai_key?: boolean;
    voice_openai_key_masked?: string | null;
    has_voice_qwen_key?: boolean;
    voice_qwen_key_masked?: string | null;
    has_image_key?: boolean;
    image_key_masked?: string | null;
    encrypted_at_rest?: boolean;
    encryption_cipher?: string;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'save_ai_config',
      provider: params.provider,
      base_url: params.baseUrl.trim(),
      model_id: params.modelId.trim(),
      ...(params.apiKey !== undefined ? { api_key: params.apiKey } : {}),
      ...(params.clearApiKey ? { clear_api_key: true } : {}),
      ...(params.voiceOpenAiApiKey !== undefined ? { voice_openai_api_key: params.voiceOpenAiApiKey } : {}),
      ...(params.clearVoiceOpenAiKey ? { clear_voice_openai_key: true } : {}),
      ...(params.voiceQwenApiKey !== undefined ? { voice_qwen_api_key: params.voiceQwenApiKey } : {}),
      ...(params.clearVoiceQwenKey ? { clear_voice_qwen_key: true } : {}),
      ...(params.imageApiKey !== undefined ? { image_api_key: params.imageApiKey } : {}),
      ...(params.clearImageKey ? { clear_image_key: true } : {}),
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

export async function fetchVoiceModelConfig(
  workspaceId: string,
): Promise<VoiceModelConfigResponse> {
  return chatFetch<VoiceModelConfigResponse>(workspaceId, {
    method: 'GET',
    query: { mode: 'voice_config' },
  });
}

export async function saveVoiceModelConfig(
  workspaceId: string,
  params: {
    activeProvider: 'openai-mini' | 'openai-pro' | 'qwen' | 'custom';
    activeVoice?: string;
    clearCustom?: boolean;
    custom?: {
      label?: string;
      protocol: 'openai-ga' | 'openai-beta' | 'qwen-omni-native' | 'qwen-text-tts';
      wsUrl: string;
      modelId: string;
      voice: string;
      apiKey?: string;
      clearApiKey?: boolean;
      useBetaHeader?: boolean;
    };
    voiceOpenAiApiKey?: string;
    clearVoiceOpenAiKey?: boolean;
    voiceQwenApiKey?: string;
    clearVoiceQwenKey?: boolean;
  },
): Promise<VoiceModelConfigResponse> {
  return chatFetch<VoiceModelConfigResponse>(workspaceId, {
    method: 'POST',
    body: {
      action: 'save_voice_config',
      active_provider: params.activeProvider,
      ...(params.activeVoice !== undefined ? { active_voice: params.activeVoice.trim() } : {}),
      ...(params.clearCustom ? { clear_custom: true } : {}),
      ...(params.custom
        ? {
            custom: {
              label: params.custom.label?.trim() || '',
              protocol: params.custom.protocol,
              ws_url: params.custom.wsUrl.trim(),
              model_id: params.custom.modelId.trim(),
              voice: params.custom.voice.trim(),
              ...(params.custom.apiKey !== undefined ? { api_key: params.custom.apiKey.trim() } : {}),
              ...(params.custom.clearApiKey ? { clear_api_key: true } : {}),
              use_beta_header: Boolean(params.custom.useBetaHeader),
            },
          }
        : {}),
      ...(params.voiceOpenAiApiKey !== undefined ? { voice_openai_api_key: params.voiceOpenAiApiKey.trim() } : {}),
      ...(params.clearVoiceOpenAiKey ? { clear_voice_openai_key: true } : {}),
      ...(params.voiceQwenApiKey !== undefined ? { voice_qwen_api_key: params.voiceQwenApiKey.trim() } : {}),
      ...(params.clearVoiceQwenKey ? { clear_voice_qwen_key: true } : {}),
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

export async function ackAllReminders(workspaceId: string) {
  return chatFetch<{ ok: boolean; count: number; acknowledged_at?: string }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'ack_all_reminders',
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
    enabled?: boolean;
  },
) {
  return chatFetch<{ ok: boolean; registered: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'register_push_token',
      device_token: params.deviceToken,
      platform: params.platform,
      token_type: params.tokenType || 'expo',
      ...(params.enabled === false ? { enabled: false } : {}),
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
    source_storage_path?: string;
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
  available_months?: string[];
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

export interface ZhixueGeneratedFileRef {
  ok?: boolean;
  artifact_id?: string | null;
  material_id?: string | null;
  storage_path?: string | null;
  signed_url?: string | null;
  file_name?: string | null;
  size_label?: string | null;
}

export interface ZhixueMonthlyReportResponse {
  ok: boolean;
  class_name: string;
  subject_name: string;
  month: string;
  students_analyzed: number;
  students_with_knowledge_map: number;
  practices_count: number;
  class_report_pdf: ZhixueGeneratedFileRef | null;
  student_pack_pdf: ZhixueGeneratedFileRef | null;
  bundle_zip: ZhixueGeneratedFileRef | null;
}

export async function generateZhixueMonthlyReport(
  workspaceId: string,
  params: {
    month?: string;
    className?: string;
    includeStudentPack?: boolean;
  } = {},
) {
  return chatFetch<ZhixueMonthlyReportResponse>(workspaceId, {
    method: 'POST',
    timeoutMs: 110_000,
    body: {
      action: 'zhixue_monthly_report',
      ...(params.month ? { month: params.month } : {}),
      ...(params.className ? { class_name: params.className } : {}),
      include_student_pack: params.includeStudentPack !== false,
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

// ============================================================================
// M41 CORE PARITY, 47 SKILLS, 4 CAPABILITY PACKAGES, BETA ADMIN & RELEASES
// ============================================================================
export interface CoreSkillItem {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  guide: string;
}

export interface CoreCapabilityPackageItem {
  package_dir: string;
  capability_id: string;
  capability_version: string;
  title: string;
  domain: string;
  risk_level: string;
  review_policy: string;
  external_policy: string;
  deliverables: { key: string; title: string; type: string }[];
}

export interface CoreV2ArchitectureInfo {
  adr: string;
  microkernel_extension: string;
  configured_extensions: number;
  microkernel_tools: readonly string[];
  context_hooks: number;
  skill_protocol_mode: string;
  gvr_dual_speed: boolean;
  anticipatory_lead_days_range: readonly [number, number];
  external_send: false;
}

export interface CoreAutonomousEngineItem {
  id:
    | 'pedagogical_algorithms'
    | 'gvr_anticipatory_engine'
    | 'web_intelligence'
    | 'l5_workspace'
    | 'rsi_engine';
  title: string;
  tier: 'Core v2' | 'L4-W' | 'L5' | 'RSI v2.1';
  summary: string;
  rpc_operations: string[];
  default_opt_in?: boolean;
  external_send: false;
  fact_write: false;
}

export interface CoreCatalogPayload {
  core_commit: string;
  total_skills: number;
  total_capabilities: number;
  total_extensions?: number;
  core_v2_architecture?: CoreV2ArchitectureInfo;
  autonomous_engines?: CoreAutonomousEngineItem[];
  categories: string[];
  capabilities: CoreCapabilityPackageItem[];
  skills: CoreSkillItem[];
}

export interface CoreAutonomyPayload {
  ok: boolean;
  core_commit: string;
  desktop_online: boolean;
  source: string;
  core_v2_architecture?: CoreV2ArchitectureInfo;
  engines: CoreAutonomousEngineItem[];
  l5_workspace: Record<string, unknown> | null;
  web_intel: Record<string, unknown> | null;
  rsi_status: Record<string, unknown> | null;
  external_send: false;
  fact_write: false;
}

export type AnticipatoryScenarioId =
  | 'term_student_reports'
  | 'parent_meeting_pack'
  | 'open_lesson_prep'
  | 'exam_analysis_pack'
  | 'next_day_lesson_pack';

export interface CoreV2AnticipatoryPrefs {
  enabled: boolean;
  daily_max_runs: number;
  daily_max_tokens: number;
  scenario_switches: Record<AnticipatoryScenarioId, boolean>;
}

export interface CoreV2AnticipatoryScenarioItem {
  id: AnticipatoryScenarioId;
  title: string;
  lead_days: number;
  output_format: 'docx' | 'pptx' | 'markdown';
  summary: string;
  enabled: boolean;
}

export interface CoreV2AnticipatoryScheduledItem {
  event_key: string;
  scenario_id: AnticipatoryScenarioId;
  scenario_title: string;
  title: string;
  due_date: string;
  days_until: number;
  lead_days: number;
  output_format: string;
  status: string;
  requires_teacher_review: boolean;
  external_send: false;
}

export interface CoreV2ReadyArtifactItem {
  artifact_id: string;
  title: string;
  relative_path: string | null;
  storage_object_key: string | null;
  task_id: string | null;
  session_id: string | null;
  origin: string | null;
  size_bytes: number;
  updated_at: string;
  status: string;
  external_send: false;
}

export interface CoreV2AnticipatoryPayload {
  ok: boolean;
  core_commit: string;
  core_v2_architecture?: CoreV2ArchitectureInfo;
  desktop_online: boolean;
  today: string;
  prefs: CoreV2AnticipatoryPrefs;
  budget_state: {
    runs_used: number;
    daily_max_runs: number;
    tokens_used: number;
    daily_max_tokens: number;
  };
  scenarios: CoreV2AnticipatoryScenarioItem[];
  scheduled: CoreV2AnticipatoryScheduledItem[];
  budget_deferred: CoreV2AnticipatoryScheduledItem[];
  ready_artifacts: CoreV2ReadyArtifactItem[];
  external_send: false;
}

export async function fetchCoreCatalog(
  workspaceId: string,
  params?: { category?: string; query?: string },
): Promise<CoreCatalogPayload> {
  return chatFetch<CoreCatalogPayload>(workspaceId, {
    method: 'GET',
    query: {
      mode: 'core_catalog',
      ...(params?.category ? { category: params.category } : {}),
      ...(params?.query ? { q: params.query } : {}),
    },
  });
}

export async function fetchCoreAutonomy(workspaceId: string): Promise<CoreAutonomyPayload> {
  return chatFetch<CoreAutonomyPayload>(workspaceId, {
    method: 'GET',
    query: { mode: 'core_autonomy' },
  });
}

export async function fetchCoreV2Anticipatory(
  workspaceId: string,
): Promise<CoreV2AnticipatoryPayload> {
  return chatFetch<CoreV2AnticipatoryPayload>(workspaceId, {
    method: 'GET',
    query: { mode: 'core_v2_anticipatory' },
  });
}

export async function updateCoreV2AnticipatoryPrefs(
  workspaceId: string,
  prefs: Partial<Omit<CoreV2AnticipatoryPrefs, 'scenario_switches'>> & {
    scenario_switches?: Partial<Record<AnticipatoryScenarioId, boolean>>;
  },
): Promise<CoreV2AnticipatoryPayload> {
  return chatFetch<CoreV2AnticipatoryPayload>(workspaceId, {
    method: 'POST',
    body: {
      action: 'core_v2_anticipatory_prefs',
      prefs,
    },
  });
}

export async function verifyCoreV2DraftApi(
  workspaceId: string,
  kind: 'parent_message' | 'student_reports' | 'exam_budget' | 'bkt_diagnosis',
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; verified?: boolean; issues?: { code: string; message: string }[]; external_send: false }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    body: {
      action: 'core_v2_verify',
      kind,
      payload,
    },
  });
}

export interface CoreEvidenceSpan {
  evidence_id: string;
  source_type: 'fact' | 'student_event' | 'memory' | 'task' | 'material' | 'reflection';
  source_id: string;
  title: string;
  excerpt: string;
  observed_on: string | null;
  student_id: string | null;
  student_name: string | null;
  confidence: 'high' | 'medium';
}

export interface CoreMemoryRecallResult {
  ok: boolean;
  source: string;
  core_commit: string;
  desktop_bridged?: boolean;
  query: string;
  needs_person_confirmation: boolean;
  ambiguous_name?: string;
  ambiguous_persons?: { student_id: string; name: string; class_name: string }[];
  resolved_student?: { student_id: string; name: string; class_name: string } | null;
  answer: string;
  evidences: CoreEvidenceSpan[];
  matched_skills?: { id: string; name: string }[];
}

export async function runCoreMemoryRecallApi(
  workspaceId: string,
  params: { query: string; confirmedStudentId?: string | null; preferDesktopCore?: boolean },
): Promise<CoreMemoryRecallResult> {
  return chatFetch<CoreMemoryRecallResult>(workspaceId, {
    method: 'POST',
    body: {
      action: 'core_memory_recall',
      query: params.query.trim(),
      ...(params.confirmedStudentId ? { confirmed_student_id: params.confirmedStudentId } : {}),
      prefer_desktop_core: params.preferDesktopCore !== false,
    },
  });
}

export interface CoreReviewQueueItem {
  command_type:
    | 'review_observation'
    | 'review_memory_candidate'
    | 'review_teacher_context'
    | 'review_work_candidate'
    | 'review_follow_up'
    | 'review_task';
  domain_label: string;
  target_id: string;
  title: string;
  summary: string;
  updated_at?: string;
}

export async function fetchCoreReviewQueue(workspaceId: string) {
  return chatFetch<{
    ok: boolean;
    core_commit: string;
    supported_review_commands: string[];
    items: CoreReviewQueueItem[];
    recent_receipts: Record<string, unknown>[];
  }>(workspaceId, {
    method: 'GET',
    query: { mode: 'core_review_queue' },
  });
}

export async function decideCoreReviewApi(
  workspaceId: string,
  params: {
    commandType: CoreReviewQueueItem['command_type'];
    targetId: string;
    decision: 'accept' | 'modify' | 'reject';
    note?: string;
  },
) {
  return chatFetch<{
    ok: boolean;
    request_id: string;
    command_type: string;
    target_kind: string;
    target_id: string;
    decision: 'accept' | 'modify' | 'reject';
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'core_review_decide',
      command_type: params.commandType,
      target_id: params.targetId,
      decision: params.decision,
      ...(params.note?.trim() ? { note: params.note.trim() } : {}),
    },
  });
}

export interface CoreScheduleConflict {
  id: string;
  conflict_key: string;
  kind: string;
  severity: string;
  title: string;
  summary: string;
  event_date: string | null;
  day_of_week: number | null;
  period: string | null;
  status: 'open' | 'resolved' | 'dismissed';
  resolution_strategy: string | null;
  resolution_note: string | null;
}

export async function fetchScheduleConflicts(workspaceId: string) {
  return chatFetch<{ ok: boolean; conflicts: CoreScheduleConflict[]; open_count: number }>(
    workspaceId,
    { method: 'GET', query: { mode: 'core_schedule_conflicts' } },
  );
}

export async function resolveScheduleConflictApi(
  workspaceId: string,
  params: { conflictId: string; decision: 'resolved' | 'dismissed' | 'open'; strategy?: string; note?: string },
) {
  return chatFetch<{ ok: boolean; conflict: CoreScheduleConflict }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'core_resolve_conflict',
      conflict_id: params.conflictId,
      decision: params.decision,
      ...(params.strategy ? { strategy: params.strategy } : {}),
      ...(params.note ? { note: params.note } : {}),
    },
  });
}

export interface CoreMaterialScheduleLink {
  id: string;
  material_id: string;
  material_title?: string;
  material_kind?: string;
  target_kind: 'timetable' | 'calendar';
  target_id: string;
  target_label: string;
  lesson_date: string | null;
  class_name: string | null;
  subject: string | null;
  note: string | null;
}

export async function fetchMaterialScheduleLinks(workspaceId: string) {
  return chatFetch<{ ok: boolean; links: CoreMaterialScheduleLink[] }>(workspaceId, {
    method: 'GET',
    query: { mode: 'core_material_links' },
  });
}

export async function mutateMaterialScheduleLinkApi(
  workspaceId: string,
  params: {
    op: 'bind' | 'unbind';
    materialId: string;
    targetKind: 'timetable' | 'calendar';
    targetId: string;
    targetLabel?: string;
    lessonDate?: string | null;
    className?: string | null;
    subject?: string | null;
    note?: string | null;
  },
) {
  return chatFetch<{ ok: boolean; link?: CoreMaterialScheduleLink; unbound?: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'core_material_link',
      op: params.op,
      material_id: params.materialId,
      target_kind: params.targetKind,
      target_id: params.targetId,
      ...(params.targetLabel ? { target_label: params.targetLabel } : {}),
      ...(params.lessonDate ? { lesson_date: params.lessonDate } : {}),
      ...(params.className ? { class_name: params.className } : {}),
      ...(params.subject ? { subject: params.subject } : {}),
      ...(params.note ? { note: params.note } : {}),
    },
  });
}

export interface CoreLessonReflectionRecord {
  reflection_id: string;
  lesson_title: string;
  class_name: string;
  subject: string;
  lesson_date: string;
  stage: 'registered' | 'completion_captured' | 'content_captured' | 'reviewed';
  completion_status: string;
  completion_note: string;
  reflection_content: string;
  next_adjustments: string[];
  review_decision: string | null;
  review_note: string | null;
  revision: number;
  history: Record<string, unknown>[];
  updated_at: string;
}

export async function fetchCoreReflections(workspaceId: string) {
  return chatFetch<{ ok: boolean; reflections: CoreLessonReflectionRecord[] }>(workspaceId, {
    method: 'GET',
    query: { mode: 'core_reflections' },
  });
}

export async function mutateCoreReflectionApi(
  workspaceId: string,
  params: {
    op: 'register' | 'capture_completion' | 'capture_content' | 'review';
    reflectionId?: string;
    lessonTitle?: string;
    className?: string;
    subject?: string;
    lessonDate?: string;
    completionStatus?: string;
    completionNote?: string;
    reflectionContent?: string;
    nextAdjustments?: string[];
    reviewDecision?: 'accepted' | 'modified' | 'rejected';
    reviewNote?: string;
  },
) {
  return chatFetch<{ ok: boolean; reflection: CoreLessonReflectionRecord }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'core_reflection_mutate',
      op: params.op,
      ...(params.reflectionId ? { reflection_id: params.reflectionId } : {}),
      ...(params.lessonTitle ? { lesson_title: params.lessonTitle } : {}),
      ...(params.className ? { class_name: params.className } : {}),
      ...(params.subject ? { subject: params.subject } : {}),
      ...(params.lessonDate ? { lesson_date: params.lessonDate } : {}),
      ...(params.completionStatus ? { completion_status: params.completionStatus } : {}),
      ...(params.completionNote ? { completion_note: params.completionNote } : {}),
      ...(params.reflectionContent ? { reflection_content: params.reflectionContent } : {}),
      ...(params.nextAdjustments ? { next_adjustments: params.nextAdjustments } : {}),
      ...(params.reviewDecision ? { review_decision: params.reviewDecision } : {}),
      ...(params.reviewNote ? { review_note: params.reviewNote } : {}),
    },
  });
}

export interface CoreParentConfirmationRecord {
  confirmation_id: string;
  student_id: string | null;
  student_name: string;
  class_name: string;
  recipient_label: string;
  parent_question: string;
  message_draft: string;
  checklist: { key: string; label: string; checked: boolean }[];
  status: 'pending_confirm' | 'recipient_confirmed' | 'cancelled';
  external_send: false;
  confirmed_at: string | null;
  updated_at: string;
}

export async function fetchParentConfirmations(workspaceId: string) {
  return chatFetch<{ ok: boolean; confirmations: CoreParentConfirmationRecord[] }>(workspaceId, {
    method: 'GET',
    query: { mode: 'core_parent_confirmations' },
  });
}

export async function mutateParentConfirmationApi(
  workspaceId: string,
  params: {
    op: 'create' | 'confirm_recipient' | 'cancel';
    confirmationId?: string;
    studentId?: string | null;
    studentName?: string;
    className?: string;
    recipientLabel?: string;
    parentQuestion?: string;
    messageDraft?: string;
  },
) {
  return chatFetch<{ ok: boolean; confirmation: CoreParentConfirmationRecord }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'core_parent_confirm_mutate',
      op: params.op,
      ...(params.confirmationId ? { confirmation_id: params.confirmationId } : {}),
      ...(params.studentId ? { student_id: params.studentId } : {}),
      ...(params.studentName ? { student_name: params.studentName } : {}),
      ...(params.className ? { class_name: params.className } : {}),
      ...(params.recipientLabel ? { recipient_label: params.recipientLabel } : {}),
      ...(params.parentQuestion ? { parent_question: params.parentQuestion } : {}),
      ...(params.messageDraft ? { message_draft: params.messageDraft } : {}),
    },
  });
}

export interface CorePreparationRunRecord {
  run_id: string;
  work_case_id: string | null;
  title: string;
  class_name: string;
  subject: string;
  target_date: string | null;
  capability_id: string | null;
  status: 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';
  attempt: number;
  deliverables_json: { key: string; title: string; type: string; content: string }[];
  evidence_gaps: string[];
  updated_at: string;
}

export async function fetchCorePreparations(workspaceId: string) {
  return chatFetch<{ ok: boolean; runs: CorePreparationRunRecord[] }>(workspaceId, {
    method: 'GET',
    query: { mode: 'core_preparations' },
  });
}

export async function mutateCorePreparationApi(
  workspaceId: string,
  params: {
    op: 'prepare' | 'run_capability' | 'cancel' | 'retry' | 'complete';
    runId?: string;
    capabilityId?: string;
    title?: string;
    className?: string;
    subject?: string;
    studentName?: string;
    contextNote?: string;
  },
) {
  return chatFetch<{ ok: boolean; run: CorePreparationRunRecord }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'core_preparation_mutate',
      op: params.op,
      ...(params.runId ? { run_id: params.runId } : {}),
      ...(params.capabilityId ? { capability_id: params.capabilityId } : {}),
      ...(params.title ? { title: params.title } : {}),
      ...(params.className ? { class_name: params.className } : {}),
      ...(params.subject ? { subject: params.subject } : {}),
      ...(params.studentName ? { student_name: params.studentName } : {}),
      ...(params.contextNote ? { context_note: params.contextNote } : {}),
    },
  });
}

export async function fetchCoreUsagePrivacy(workspaceId: string) {
  return chatFetch<{
    ok: boolean;
    privacy: {
      consent_enabled: boolean;
      consent_scope: string;
      last_erased_at: string | null;
      updated_at: string | null;
    };
    event_count: number;
  }>(workspaceId, { method: 'GET', query: { mode: 'core_usage_privacy' } });
}

export async function setCoreUsageConsentApi(
  workspaceId: string,
  enabled: boolean,
  scope?: 'none' | 'local_only' | 'product_improvement',
) {
  return chatFetch<{ ok: boolean }>(workspaceId, {
    method: 'POST',
    body: { action: 'core_usage_consent', enabled, ...(scope ? { scope } : {}) },
  });
}

export async function eraseCoreUsageDataApi(workspaceId: string) {
  return chatFetch<{ ok: boolean; erased: boolean }>(workspaceId, {
    method: 'POST',
    body: { action: 'core_usage_erase' },
  });
}

export async function syncUnifiedCloudSessionsApi(workspaceId: string) {
  return chatFetch<{ ok: boolean; cloud_sessions_seen: number; mirrored_to_mobile: number }>(
    workspaceId,
    { method: 'POST', body: { action: 'core_sync_sessions' } },
  );
}

export interface BetaSeatSummary {
  workspace_id: string;
  emails: string[];
  is_owner: boolean;
  billing_tier: string;
  require_byok: boolean;
  voice_trial_limit: number;
  voice_calls_used: number;
  voice_daily_limit: number;
  invite_label: string | null;
  provider: string | null;
  model_id: string | null;
  has_llm_key: boolean;
  has_voice_key: boolean;
  has_image_key: boolean;
  encrypted_at_rest: boolean;
  created_at: string;
}

export async function fetchBetaAdminSeats(workspaceId: string) {
  return chatFetch<{ ok: boolean; total_seats: number; beta_seats: number; seats: BetaSeatSummary[] }>(
    workspaceId,
    { method: 'GET', query: { mode: 'beta_admin' } },
  );
}

export async function createBetaUserApi(
  workspaceId: string,
  params: { email: string; password: string; inviteLabel?: string; voiceTrialLimit?: number; requireByok?: boolean },
) {
  return chatFetch<{
    ok: boolean;
    user_id: string;
    email: string;
    workspace_id: string;
    require_byok: boolean;
    voice_trial_limit: number;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'beta_admin_create_user',
      email: params.email.trim(),
      password: params.password.trim(),
      ...(params.inviteLabel ? { invite_label: params.inviteLabel.trim() } : {}),
      voice_trial_limit: params.voiceTrialLimit ?? 3,
      require_byok: params.requireByok !== false,
    },
  });
}

export async function updateBetaQuotaApi(
  workspaceId: string,
  params: {
    targetWorkspaceId: string;
    requireByok?: boolean;
    voiceTrialLimit?: number;
    resetVoiceUsage?: boolean;
    inviteLabel?: string;
  },
) {
  return chatFetch<{ ok: boolean }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'beta_admin_update_quota',
      target_workspace_id: params.targetWorkspaceId,
      ...(params.requireByok !== undefined ? { require_byok: params.requireByok } : {}),
      ...(params.voiceTrialLimit !== undefined ? { voice_trial_limit: params.voiceTrialLimit } : {}),
      ...(params.resetVoiceUsage ? { reset_voice_usage: true } : {}),
      ...(params.inviteLabel !== undefined ? { invite_label: params.inviteLabel } : {}),
    },
  });
}

export async function migrateEncryptKeysApi(workspaceId: string) {
  return chatFetch<{ ok: boolean; scanned: number; encrypted_rows: number }>(workspaceId, {
    method: 'POST',
    body: { action: 'beta_migrate_encrypt_keys' },
  });
}

export interface BetaInviteRedemption {
  id: string;
  code: string;
  workspace_id: string | null;
  account_id: string | null;
  account_name: string;
  email: string;
  display_name: string | null;
  redeemed_at: string;
}

export interface BetaInviteCodeRecord {
  code: string;
  label: string | null;
  max_uses: number;
  used_count: number;
  voice_trial_limit: number;
  require_byok: boolean;
  is_active: boolean;
  status: 'active' | 'exhausted' | 'disabled' | 'expired';
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  redemptions: BetaInviteRedemption[];
}

export async function fetchBetaInviteCodes(workspaceId: string) {
  return chatFetch<{
    ok: boolean;
    total_codes: number;
    active_codes: number;
    total_redemptions: number;
    codes: BetaInviteCodeRecord[];
  }>(workspaceId, {
    method: 'GET',
    query: { mode: 'beta_invite_codes' },
  });
}

export async function createBetaInviteCodeApi(
  workspaceId: string,
  params: {
    prefix?: string;
    label?: string;
    maxUses?: number;
    expiresDays?: number | null;
    voiceTrialLimit?: number;
  } = {},
) {
  return chatFetch<{
    ok: boolean;
    invite: BetaInviteCodeRecord;
  }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'beta_create_invite_code',
      ...(params.prefix?.trim() ? { prefix: params.prefix.trim() } : {}),
      ...(params.label?.trim() ? { label: params.label.trim() } : {}),
      max_uses: params.maxUses ?? 1,
      ...(params.expiresDays ? { expires_days: params.expiresDays } : {}),
      voice_trial_limit: params.voiceTrialLimit ?? 3,
    },
  });
}

export async function toggleBetaInviteCodeApi(
  workspaceId: string,
  code: string,
  isActive: boolean,
) {
  return chatFetch<{ ok: boolean; invite: BetaInviteCodeRecord }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'beta_toggle_invite_code',
      code,
      is_active: isActive,
    },
  });
}

export async function redeemInviteCodeApi(params: {
  code: string;
  account: string;
  password: string;
  displayName?: string;
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/edupi-mobile-chat`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({
        action: 'redeem_invite_code',
        code: params.code.trim().toUpperCase(),
        account: params.account.trim(),
        password: params.password.trim(),
        ...(params.displayName?.trim() ? { display_name: params.displayName.trim() } : {}),
      }),
    });
    const rawText = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }
    if (!response.ok || parsed.ok === false) {
      const msg =
        (typeof parsed.error === 'string' && parsed.error) ||
        (typeof parsed.message === 'string' && parsed.message) ||
        '邀请码激活失败，请检查邀请码和账号信息后重试。';
      throw new EduPiApiError(
        typeof parsed.code === 'string' ? parsed.code : 'invite_redeem_failed',
        msg,
        response.status,
      );
    }
    return parsed as {
      ok: boolean;
      code: string;
      user_id: string;
      login_account: string;
      email: string;
      display_name: string | null;
      workspace_id: string;
      require_byok: boolean;
      voice_trial_limit: number;
    };
  } catch (err) {
    if (err instanceof EduPiApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new EduPiApiError('timeout', '激活请求超时，请检查网络后重试。', 504);
    }
    throw new EduPiApiError('network_error', '无法连接云端服务，请检查网络。', 503);
  } finally {
    clearTimeout(timer);
  }
}

export interface ServerAppReleaseRecord {
  build_number: number;
  version: string;
  title: string;
  summary: string;
  highlights: { icon?: string; title: string; desc: string }[];
  force_prompt?: boolean;
  testflight_url?: string | null;
  published_at?: string;
}

export async function fetchAppReleaseInfo(workspaceId: string) {
  return chatFetch<{
    ok: boolean;
    latest: ServerAppReleaseRecord | null;
    history: ServerAppReleaseRecord[];
  }>(workspaceId, {
    method: 'GET',
    query: { mode: 'app_release' },
  });
}

// =============================================================================
// M45 Classroom Acoustic Copilot & Post-Class Evidence-Grade Obsidian Review
// =============================================================================

export interface ClassroomLiveNudgeResponse {
  ok: boolean;
  kind: 'missed_point' | 'deepen' | 'pace' | 'praise' | string;
  nudge: string;
  detail: string;
  tokens_used: number | null;
}

export async function requestClassroomLiveNudge(
  workspaceId: string,
  params: {
    lessonTitle: string;
    subject?: string;
    className?: string;
    currentStage: string;
    remainingMin: number;
    uncoveredPoints: string[];
    transcriptTail: string;
    fakeQuestionCount: number;
    monologueSec: number;
    waitTimeCount: number;
  },
): Promise<ClassroomLiveNudgeResponse> {
  return chatFetch<ClassroomLiveNudgeResponse>(workspaceId, {
    method: 'POST',
    body: {
      action: 'classroom_live_nudge',
      lesson_title: params.lessonTitle,
      subject: params.subject ?? '',
      class_name: params.className ?? '',
      current_stage: params.currentStage,
      remaining_min: params.remainingMin,
      uncovered_points: params.uncoveredPoints,
      transcript_tail: params.transcriptTail.slice(-680),
      fake_question_count: params.fakeQuestionCount,
      monologue_sec: params.monologueSec,
      wait_time_count: params.waitTimeCount,
    },
  });
}

export type ClassroomAdaptationStage = 'observing' | 'adapting' | 'tailored';

export interface ClassroomAdaptiveDimension {
  key: string;
  label: string;
  reason: string;
  addedAt?: string;
}

export interface ClassroomSignalCard {
  kind: 'highlight' | 'pacing' | 'questioning' | 'student_evidence' | 'next_step';
  title: string;
  body: string;
  evidence?: string;
}

export interface ClassroomTeacherProfile {
  recorded_sessions_count: number;
  stage: ClassroomAdaptationStage;
  stage_label: string;
  stage_hint: string;
  adopted_dimensions: ClassroomAdaptiveDimension[];
  dismissed_keys: string[];
  proposed_dimensions: ClassroomAdaptiveDimension[];
  recent_reviews: {
    artifact_id: string;
    title: string;
    updated_at: string;
    duration_sec: number | null;
    summary: string;
  }[];
}

export async function fetchClassroomProfile(workspaceId: string): Promise<ClassroomTeacherProfile> {
  const res = await chatFetch<{ ok: boolean; profile: ClassroomTeacherProfile }>(workspaceId, {
    method: 'GET',
    query: { mode: 'classroom_profile' },
  });
  return res.profile;
}

export async function submitClassroomProfileFeedback(
  workspaceId: string,
  params: {
    op: 'adopt' | 'dismiss' | 'remove';
    dimensionKey: string;
    label?: string;
    reason?: string;
  },
): Promise<ClassroomTeacherProfile> {
  const res = await chatFetch<{ ok: boolean; profile: ClassroomTeacherProfile }>(workspaceId, {
    method: 'POST',
    body: {
      action: 'classroom_profile_feedback',
      op: params.op,
      dimension_key: params.dimensionKey,
      ...(params.label ? { label: params.label } : {}),
      ...(params.reason ? { reason: params.reason } : {}),
    },
  });
  return res.profile;
}

export interface ClassroomSliceTranscribeResponse {
  ok: boolean;
  slice_index: number;
  total_slices: number;
  transcript: string;
  asr_source: string;
  warning?: string;
}

export async function transcribeClassroomSlice(
  workspaceId: string,
  params: {
    audioBase64?: string;
    storagePath?: string;
    sliceIndex: number;
    totalSlices: number;
  },
): Promise<ClassroomSliceTranscribeResponse> {
  return chatFetch<ClassroomSliceTranscribeResponse>(workspaceId, {
    method: 'POST',
    timeoutMs: 60_000,
    body: {
      action: 'classroom_transcribe_slice',
      ...(params.audioBase64 ? { audio_base64: params.audioBase64 } : {}),
      ...(params.storagePath ? { storage_path: params.storagePath } : {}),
      slice_index: params.sliceIndex,
      total_slices: params.totalSlices,
    },
  });
}

export interface ClassroomMindMapBranch {
  title: string;
  children: string[];
}

export interface ClassroomMindMapData {
  root: string;
  branches: ClassroomMindMapBranch[];
}

export interface ClassroomKnowledgePoint {
  title: string;
  desc: string;
}

export interface ClassroomChapterItem {
  time_sec: number;
  time_label: string;
  title: string;
  summary: string;
}

export interface ClassroomKeyQuestionItem {
  time_label?: string;
  minute?: number;
  score?: number;
  quote: string;
  bloom: string;
  four_mat: string;
  ire?: string;
  feedback_type?: string;
  evaluation: string;
  suggestion: string;
}

export interface ClassroomBehaviorLane {
  label: string;
  sec: number;
  pct: number;
  segments: { start_min: number; end_min: number }[];
}

export interface ClassroomLearningPyramidTier {
  label: string;
  pct: number;
  retention_rate: number;
  kind: 'passive' | 'active';
}

export interface ClassroomStandardLevelDesc {
  label: string;
  description: string;
}

export interface ClassroomStandardSubIndicator {
  code?: string;
  name: string;
  weight?: number;
  key_observation?: string;
  levels?: ClassroomStandardLevelDesc[];
}

export interface ClassroomStandardDimension {
  name: string;
  weight?: number;
  criteria: string;
  indicators?: string[];
  sub_indicators?: ClassroomStandardSubIndicator[];
}

export interface ClassroomStandardRubric {
  standard_name: string;
  school_or_group?: string;
  summary?: string;
  dimensions: ClassroomStandardDimension[];
  applicable_scenarios?: string[];
}

export interface ClassroomStandardSkill {
  skill_id: string;
  name: string;
  description: string;
  content: string;
  source: string;
  enabled: boolean;
  skill_kind: 'classroom_standard' | 'general';
  apply_to_classroom: boolean;
  rubric_json: ClassroomStandardRubric;
  updated_at?: string;
}

export interface ClassroomStandardProposal {
  suggested_skill_id: string;
  standard_name: string;
  school_or_group?: string;
  summary: string;
  dimensions: ClassroomStandardDimension[];
  skill_markdown?: string;
}

export interface ClassroomStandardSubScore {
  code?: string;
  name: string;
  weight?: number;
  score: number;
  level?: string;
  status: '达标' | '部分达标' | '待加强' | string;
  evidence: string;
  suggestion: string;
}

export interface ClassroomStandardDimensionEval {
  name: string;
  weight?: number;
  score: number;
  level?: string;
  status: '达标' | '部分达标' | '待加强' | string;
  evidence: string;
  suggestion: string;
  sub_scores?: ClassroomStandardSubScore[];
}

export interface ClassroomStandardEvaluation {
  skill_id: string;
  standard_name: string;
  school_or_group?: string;
  overall_score: number;
  overall_verdict: string;
  summary: string;
  dimensions: ClassroomStandardDimensionEval[];
}

export interface ClassroomTeachingAnalysis {
  speech_metrics?: {
    duration_sec: number;
    teacher_speak_sec: number;
    word_count: number;
    chars_per_sec: number;
    pace_verdict: string;
    wait_time_count: number;
    longest_monologue_sec: number;
  };
  time_distribution?: {
    teacher_pct: number;
    interaction_pct: number;
    silence_pct: number;
    teacher_sec: number;
    interaction_sec: number;
    silence_sec: number;
    teaching_style: string;
    timeline_bins?: {
      minute: number;
      energyDb?: number;
      participationScore?: number;
      mode: 'teacher' | 'student' | 'discuss' | 'silence';
    }[];
  };
  behavior_timeline?: ClassroomBehaviorLane[];
  pta_model?: ClassroomBehaviorLane[];
  learning_pyramid?: {
    comment: string;
    tiers: ClassroomLearningPyramidTier[];
    passive_pct: number;
    active_pct: number;
    estimated_retention_pct: number;
  };
  curriculum_alignment?: {
    summary: string;
    core_competencies: string[];
    suggestions: string[];
  };
  process_reconstruction?: {
    pre_in_level: '初阶' | '进阶' | '高阶' | string;
    in_post_level: '初阶' | '进阶' | '高阶' | string;
    pre_in_score: number;
    in_post_score: number;
    comment: string;
    suggestion: string;
  };
  chapters?: ClassroomChapterItem[];
  question_analysis?: {
    summary: string;
    total_questions: number;
    eval_count?: number;
    avg_effectiveness: number;
    scatter_points?: { minute: number; score: number }[];
    ire_counts?: {
      normal: number;
      follow_up: number;
      think_then_answer: number;
      no_response: number;
    };
    bloom_counts: {
      remember: number;
      understand: number;
      apply: number;
      analyze: number;
      evaluate: number;
      create: number;
    };
    four_mat_counts: {
      what: number;
      why: number;
      how: number;
      what_if: number;
    };
    wait_time_buckets?: {
      under_3s: number;
      sec_3_5: number;
      over_5s: number;
    };
    response_time_buckets?: {
      under_5s: number;
      sec_5_15: number;
      over_15s: number;
    };
    feedback_counts?: {
      simple_praise: number;
      specific_praise: number;
      encourage: number;
      negative: number;
      repeat: number;
    };
    key_questions: ClassroomKeyQuestionItem[];
  };
  flanders?: {
    id_ratio: number;
    pssr: number;
    ccr: number;
    pir: number;
    tqr: number;
    summary: string;
  };
  st_rt_ch?: {
    rt: number;
    ch: number;
    mode_label: '练习型' | '对话型' | '混合型' | '讲授型' | string;
    comment: string;
    st_points: { t: number; s: number }[];
  };
  standard_evaluations?: ClassroomStandardEvaluation[];
  interaction_suggestions?: { title: string; suggestion: string }[];
  analysis_model?: string;
  asr_model?: string;
}

export interface ClassroomRecordingListItem {
  recording_id: string;
  local_session_id: string;
  lesson_title: string;
  subject: string;
  class_name: string;
  recorded_at: string;
  duration_sec: number;
  slice_count: number;
  uploaded_slices: number;
  transcript_chars: number;
  transcript_preview: string;
  asr_source: string;
  asr_model?: string;
  review_status: 'uploaded' | 'processing' | 'reviewed' | 'failed' | string;
  review_error: string | null;
  review_artifact_id: string | null;
  processing_stage?: string;
  processing_progress?: number;
  has_mind_map?: boolean;
  has_polished_transcript?: boolean;
  knowledge_points_count?: number;
  narrative_summary: string;
  updated_at: string;
}

export interface ClassroomRecordingSignedSlice {
  index: number;
  path: string;
  bytes: number;
  mime: string;
  signed_url: string | null;
}

export interface ClassroomRecordingDetail {
  recording_id: string;
  local_session_id: string;
  lesson_title: string;
  subject: string;
  class_name: string;
  recorded_at: string;
  duration_sec: number;
  slice_count: number;
  audio_storage_paths: { index: number; path: string; bytes: number; mime: string }[];
  signed_slices: ClassroomRecordingSignedSlice[];
  transcript: string;
  polished_transcript?: string;
  asr_source: string;
  asr_model?: string;
  acoustics: Record<string, unknown>;
  board_snaps: { timestampSec?: number; note?: string }[];
  review_status: 'uploaded' | 'processing' | 'reviewed' | 'failed' | string;
  review_error: string | null;
  review_artifact_id: string | null;
  processing_stage?: string;
  processing_progress?: number;
  mind_map?: ClassroomMindMapData | null;
  knowledge_points?: ClassroomKnowledgePoint[];
  teaching_analysis?: ClassroomTeachingAnalysis | null;
  review_markdown: string;
  obsidian_markdown: string;
  narrative_summary: string;
  signal_cards: ClassroomSignalCard[];
  proposed_adaptations: ClassroomAdaptiveDimension[];
  updated_at: string;
}

export async function fetchClassroomRecordings(
  workspaceId: string,
): Promise<ClassroomRecordingListItem[]> {
  const res = await chatFetch<{ ok: boolean; recordings?: ClassroomRecordingListItem[] }>(
    workspaceId,
    {
      method: 'GET',
      query: { mode: 'classroom_recordings' },
      timeoutMs: 25_000,
    },
  );
  return Array.isArray(res.recordings) ? res.recordings : [];
}

export async function fetchClassroomRecordingDetail(
  workspaceId: string,
  params: { recordingId?: string; localSessionId?: string },
): Promise<ClassroomRecordingDetail> {
  const query: Record<string, string> = { mode: 'classroom_recording_detail' };
  if (params.recordingId) query.recording_id = params.recordingId;
  if (params.localSessionId) query.local_session_id = params.localSessionId;
  const res = await chatFetch<{ ok: boolean; recording: ClassroomRecordingDetail }>(workspaceId, {
    method: 'GET',
    query,
    timeoutMs: 25_000,
  });
  return res.recording;
}

export async function upsertClassroomRecording(
  workspaceId: string,
  params: {
    localSessionId: string;
    lessonTitle: string;
    subject?: string;
    className?: string;
    durationSec: number;
    sliceCount: number;
    transcript?: string;
    asrSource?: string;
    acoustics?: Record<string, unknown>;
    boardSnaps?: { timestampSec: number; note?: string }[];
    recordedAt?: string;
  },
): Promise<{
  ok: boolean;
  recording: {
    recording_id: string;
    local_session_id: string;
    lesson_title: string;
    slice_count: number;
    audio_storage_paths: { index: number; path: string; bytes: number; mime: string }[];
    review_status: string;
  };
}> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 30_000,
    body: {
      action: 'classroom_recording_upsert',
      local_session_id: params.localSessionId,
      lesson_title: params.lessonTitle,
      subject: params.subject ?? '',
      class_name: params.className ?? '',
      duration_sec: params.durationSec,
      slice_count: params.sliceCount,
      ...(params.transcript !== undefined ? { transcript: params.transcript } : {}),
      ...(params.asrSource ? { asr_source: params.asrSource } : {}),
      ...(params.acoustics ? { acoustics: params.acoustics } : {}),
      ...(params.boardSnaps ? { board_snaps: params.boardSnaps } : {}),
      ...(params.recordedAt ? { recorded_at: params.recordedAt } : {}),
    },
  });
}

export async function uploadClassroomAudioSlice(
  workspaceId: string,
  params: {
    localSessionId: string;
    sliceIndex: number;
    totalSlices: number;
    audioBase64: string;
    lessonTitle?: string;
    subject?: string;
    className?: string;
    durationSec?: number;
  },
): Promise<{
  ok: boolean;
  recording_id: string | null;
  slice_index: number;
  total_slices: number;
  storage_path: string;
  bytes: number;
  uploaded_count: number;
  audio_storage_paths?: { index: number; path: string; bytes: number; mime: string }[];
}> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 90_000,
    body: {
      action: 'classroom_upload_slice',
      local_session_id: params.localSessionId,
      slice_index: params.sliceIndex,
      total_slices: params.totalSlices,
      audio_base64: params.audioBase64,
      ...(params.lessonTitle ? { lesson_title: params.lessonTitle } : {}),
      ...(params.subject ? { subject: params.subject } : {}),
      ...(params.className ? { class_name: params.className } : {}),
      ...(typeof params.durationSec === 'number' ? { duration_sec: params.durationSec } : {}),
    },
  });
}

/**
 * M58 Hardened: Native iOS background disk-streaming PUT via `expo-file-system` `file.upload()`
 * (zero JS memory copy, survives screen lock, bypasses Edge proxy limits).
 * Strictly separates PUT errors from confirm errors so a confirm hiccup NEVER re-uploads audio via slow base64.
 */
export async function uploadClassroomAudioSliceDirect(
  workspaceId: string,
  params: {
    uri: string;
    localSessionId: string;
    sliceIndex: number;
    totalSlices: number;
    lessonTitle?: string;
    subject?: string;
    className?: string;
    durationSec?: number;
  },
): Promise<{
  ok: boolean;
  skipped_empty?: boolean;
  recording_id: string | null;
  slice_index: number;
  total_slices: number;
  storage_path: string;
  bytes: number;
  uploaded_count: number;
  audio_storage_paths?: { index: number; path: string; bytes: number; mime: string }[];
}> {
  const file = new ExpoFile(params.uri);
  if (!file.exists) {
    throw new Error('本机录音切片文件不存在，可能已被系统清理');
  }
  const fileSize = typeof file.size === 'number' && Number.isFinite(file.size) ? file.size : 0;
  if (fileSize < 256) {
    return {
      ok: true,
      skipped_empty: true,
      recording_id: null,
      slice_index: params.sliceIndex,
      total_slices: params.totalSlices,
      storage_path: '',
      bytes: fileSize,
      uploaded_count: 0,
    };
  }
  const isCaf = params.uri.toLowerCase().endsWith('.caf');
  const ext = isCaf ? 'caf' : 'm4a';
  const contentType = isCaf ? 'audio/x-caf' : 'audio/mp4';

  let signedStoragePath = '';
  let signedContentType = contentType;
  let directPutSucceeded = false;

  try {
    const signRes = await chatFetch<{
      ok: boolean;
      storage_path: string;
      signed_upload_url: string;
      content_type: string;
    }>(workspaceId, {
      method: 'POST',
      timeoutMs: 25_000,
      body: {
        action: 'classroom_create_slice_upload_url',
        local_session_id: params.localSessionId,
        slice_index: params.sliceIndex,
        total_slices: params.totalSlices,
        ext,
      },
    });

    if (signRes.ok && signRes.signed_upload_url) {
      signedStoragePath = signRes.storage_path;
      signedContentType = signRes.content_type || contentType;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 75_000);
      try {
        const upResult = await file.upload(signRes.signed_upload_url, {
          httpMethod: 'PUT',
          uploadType: UploadType.BINARY_CONTENT,
          sessionType: 'background',
          headers: {
            'Content-Type': signedContentType,
            'x-upsert': 'true',
          },
          signal: controller.signal,
        });
        if (upResult.status < 200 || upResult.status >= 300) {
          throw new Error(`Storage PUT HTTP ${upResult.status}`);
        }
        directPutSucceeded = true;
      } finally {
        clearTimeout(timer);
      }
    }
  } catch {
    directPutSucceeded = false;
  }

  // If direct PUT landed in Storage, confirm atomically (with 2 fast confirm-only retries — never re-upload!)
  if (directPutSucceeded && signedStoragePath) {
    let lastConfirmErr: unknown = null;
    for (let cTry = 1; cTry <= 2; cTry += 1) {
      try {
        return await chatFetch(workspaceId, {
          method: 'POST',
          timeoutMs: 25_000,
          body: {
            action: 'classroom_confirm_slice_upload',
            local_session_id: params.localSessionId,
            slice_index: params.sliceIndex,
            total_slices: params.totalSlices,
            storage_path: signedStoragePath,
            bytes: fileSize,
            content_type: signedContentType,
            ...(params.lessonTitle ? { lesson_title: params.lessonTitle } : {}),
            ...(params.subject ? { subject: params.subject } : {}),
            ...(params.className ? { class_name: params.className } : {}),
            ...(typeof params.durationSec === 'number' ? { duration_sec: params.durationSec } : {}),
          },
        });
      } catch (err) {
        lastConfirmErr = err;
        if (cTry < 2) await new Promise((r) => setTimeout(r, 1200));
      }
    }
    throw lastConfirmErr instanceof Error ? lastConfirmErr : new Error('确认切片上传失败');
  }

  // Clean fallback to base64 proxy upload ONLY when direct Storage PUT itself failed
  const b64 = await file.base64();
  if (!b64 || b64.length < 200) {
    return {
      ok: true,
      skipped_empty: true,
      recording_id: null,
      slice_index: params.sliceIndex,
      total_slices: params.totalSlices,
      storage_path: '',
      bytes: 0,
      uploaded_count: 0,
    };
  }
  return uploadClassroomAudioSlice(workspaceId, {
    localSessionId: params.localSessionId,
    sliceIndex: params.sliceIndex,
    totalSlices: params.totalSlices,
    audioBase64: b64,
    lessonTitle: params.lessonTitle,
    subject: params.subject,
    className: params.className,
    durationSec: params.durationSec,
  });
}

export async function fetchClassroomStandards(
  workspaceId: string,
): Promise<ClassroomStandardSkill[]> {
  const res = await chatFetch<{ ok: boolean; standards?: ClassroomStandardSkill[] }>(workspaceId, {
    method: 'GET',
    query: { mode: 'classroom_standards' },
    timeoutMs: 20_000,
  });
  return Array.isArray(res.standards) ? res.standards : [];
}

export async function extractClassroomStandard(
  workspaceId: string,
  params: {
    rawText?: string;
    imageDataUrl?: string;
    fileBase64?: string;
    fileName?: string;
    hintName?: string;
  },
): Promise<ClassroomStandardProposal> {
  const res = await chatFetch<{ ok: boolean; proposal: ClassroomStandardProposal }>(workspaceId, {
    method: 'POST',
    timeoutMs: 75_000,
    body: {
      action: 'classroom_extract_standard',
      ...(params.rawText ? { raw_text: params.rawText } : {}),
      ...(params.imageDataUrl ? { image_data_url: params.imageDataUrl } : {}),
      ...(params.fileBase64 ? { file_base64: params.fileBase64 } : {}),
      ...(params.fileName ? { file_name: params.fileName } : {}),
      ...(params.hintName ? { hint_name: params.hintName } : {}),
    },
  });
  return res.proposal;
}

export async function saveClassroomStandardSkill(
  workspaceId: string,
  params: {
    skillId?: string;
    standardName: string;
    schoolOrGroup?: string;
    summary?: string;
    dimensions: ClassroomStandardDimension[];
    skillMarkdown?: string;
    enabled?: boolean;
    applyToClassroom?: boolean;
  },
): Promise<ClassroomStandardSkill> {
  const res = await chatFetch<{ ok: boolean; standard: ClassroomStandardSkill }>(workspaceId, {
    method: 'POST',
    timeoutMs: 25_000,
    body: {
      action: 'classroom_save_standard_skill',
      ...(params.skillId ? { skill_id: params.skillId } : {}),
      standard_name: params.standardName,
      ...(params.schoolOrGroup ? { school_or_group: params.schoolOrGroup } : {}),
      ...(params.summary ? { summary: params.summary } : {}),
      dimensions: params.dimensions,
      ...(params.skillMarkdown ? { skill_markdown: params.skillMarkdown } : {}),
      enabled: params.enabled !== false,
      apply_to_classroom: params.applyToClassroom !== false,
    },
  });
  return res.standard;
}

export async function toggleClassroomStandard(
  workspaceId: string,
  params: {
    skillId: string;
    enabled?: boolean;
    applyToClassroom?: boolean;
  },
): Promise<{ ok: boolean }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 20_000,
    body: {
      action: 'classroom_toggle_standard',
      skill_id: params.skillId,
      ...(typeof params.enabled === 'boolean' ? { enabled: params.enabled } : {}),
      ...(typeof params.applyToClassroom === 'boolean'
        ? { apply_to_classroom: params.applyToClassroom }
        : {}),
    },
  });
}

export type DocTemplateCategory =
  | 'study_guide'
  | 'homework'
  | 'exam'
  | 'lesson_plan'
  | 'research'
  | 'notice';

export interface DocumentTemplateSpec {
  preset?: string;
  output_format?: 'latex_pdf' | 'word_docx';
  color_mode?: 'bw_print' | 'editorial';
  page_layout?: 'a4_portrait' | 'a3_two_col' | 'b4_two_col';
  margins_cm?: { top: number; bottom: number; left: number; right: number };
  font_east_asia?: string;
  font_ascii?: string;
  body_size_pt?: number;
  title_size_pt?: number;
  line_spacing?: number;
  paragraph_before_pt?: number;
  paragraph_after_pt?: number;
  header_style?: 'single_line_compact' | 'two_line_lesson' | 'exam_full' | 'centered_title' | 'none';
  show_watermark_header?: boolean;
  header_text?: string;
  show_page_number_footer?: boolean;
  no_essay_underlines?: boolean;
  preserve_blank_lines?: boolean;
  question_blank_lines?: number;
  calc_blank_lines?: number;
  essay_blank_lines?: number;
  challenge_blank_lines?: number;
  add_solve_prefix?: boolean;
  outline_headings?: string[];
  source_file_name?: string;
}

export interface DocumentTemplateSkill {
  skill_id: string;
  name: string;
  description: string;
  content: string;
  source: string;
  enabled: boolean;
  skill_kind: 'document_template';
  template_category: DocTemplateCategory;
  is_default_template: boolean;
  template_spec_json: DocumentTemplateSpec;
  source_storage_path?: string;
  updated_at?: string;
}

export interface DocumentTemplateProposal {
  suggested_skill_id: string;
  name: string;
  category: DocTemplateCategory;
  description: string;
  template_spec: DocumentTemplateSpec;
  custom_rules?: string;
  content: string;
  source_storage_path?: string;
  analysis_metrics?: {
    page_size?: string;
    margins_cm?: { top: number; bottom: number; left: number; right: number };
    font_east_asia?: string;
    body_size_pt?: number;
    line_spacing?: number;
    blank_runs?: number[];
    standalone_underline_lines?: number;
    table_count?: number;
    formula_count?: number;
    image_count?: number;
  } | null;
}

export async function fetchDocumentTemplates(
  workspaceId: string,
): Promise<DocumentTemplateSkill[]> {
  const res = await chatFetch<{ ok: boolean; templates?: DocumentTemplateSkill[] }>(workspaceId, {
    method: 'GET',
    query: { mode: 'doc_templates' },
    timeoutMs: 20_000,
  });
  return Array.isArray(res.templates) ? res.templates : [];
}

export async function extractDocumentTemplate(
  workspaceId: string,
  params: {
    name?: string;
    category?: DocTemplateCategory;
    rawText?: string;
    imageBase64?: string;
    fileBase64?: string;
    fileName?: string;
    storagePath?: string;
  },
): Promise<DocumentTemplateProposal> {
  const res = await chatFetch<{ ok: boolean; proposal: DocumentTemplateProposal }>(workspaceId, {
    method: 'POST',
    timeoutMs: 65_000,
    body: {
      action: 'doc_template_extract',
      ...(params.name ? { name: params.name } : {}),
      ...(params.category ? { category: params.category } : {}),
      ...(params.rawText ? { raw_text: params.rawText } : {}),
      ...(params.imageBase64 ? { image_base64: params.imageBase64 } : {}),
      ...(params.fileBase64 ? { file_base64: params.fileBase64 } : {}),
      ...(params.fileName ? { file_name: params.fileName } : {}),
      ...(params.storagePath ? { storage_path: params.storagePath } : {}),
    },
  });
  return res.proposal;
}

export async function saveDocumentTemplateSkill(
  workspaceId: string,
  params: {
    skillId?: string;
    name: string;
    category: DocTemplateCategory;
    description?: string;
    templateSpec: DocumentTemplateSpec;
    customRules?: string;
    content?: string;
    enabled?: boolean;
    isDefaultTemplate?: boolean;
    sourceStoragePath?: string;
  },
): Promise<DocumentTemplateSkill> {
  const res = await chatFetch<{ ok: boolean; template: DocumentTemplateSkill }>(workspaceId, {
    method: 'POST',
    timeoutMs: 25_000,
    body: {
      action: 'doc_template_save',
      ...(params.skillId ? { skill_id: params.skillId } : {}),
      name: params.name,
      category: params.category,
      ...(params.description !== undefined ? { description: params.description } : {}),
      template_spec: params.templateSpec,
      ...(params.customRules !== undefined ? { custom_rules: params.customRules } : {}),
      ...(params.content ? { content: params.content } : {}),
      enabled: params.enabled !== false,
      is_default_template: params.isDefaultTemplate === true,
      ...(params.sourceStoragePath ? { source_storage_path: params.sourceStoragePath } : {}),
    },
  });
  return res.template;
}

export async function toggleDocumentTemplate(
  workspaceId: string,
  params: {
    skillId: string;
    enabled?: boolean;
    isDefaultTemplate?: boolean;
  },
): Promise<DocumentTemplateSkill> {
  const res = await chatFetch<{ ok: boolean; template: DocumentTemplateSkill }>(workspaceId, {
    method: 'POST',
    timeoutMs: 20_000,
    body: {
      action: 'doc_template_toggle',
      skill_id: params.skillId,
      ...(typeof params.enabled === 'boolean' ? { enabled: params.enabled } : {}),
      ...(typeof params.isDefaultTemplate === 'boolean'
        ? { is_default_template: params.isDefaultTemplate }
        : {}),
    },
  });
  return res.template;
}

export async function deleteDocumentTemplate(
  workspaceId: string,
  skillId: string,
): Promise<{ ok: boolean }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 20_000,
    body: {
      action: 'doc_template_delete',
      skill_id: skillId,
    },
  });
}

export async function deleteClassroomStandard(
  workspaceId: string,
  skillId: string,
): Promise<{ ok: boolean }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 20_000,
    body: {
      action: 'delete_skill',
      skill_id: skillId,
    },
  });
}

export async function deleteClassroomRecording(
  workspaceId: string,
  params: { recordingId?: string; localSessionId?: string },
): Promise<{ ok: boolean; deleted: boolean; removed_files?: number }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 25_000,
    body: {
      action: 'classroom_recording_delete',
      ...(params.recordingId ? { recording_id: params.recordingId } : {}),
      ...(params.localSessionId ? { local_session_id: params.localSessionId } : {}),
    },
  });
}

export async function renameClassroomRecording(
  workspaceId: string,
  params: {
    recordingId?: string;
    localSessionId?: string;
    lessonTitle: string;
    subject?: string;
    className?: string;
  },
): Promise<{
  ok: boolean;
  recording: {
    recording_id: string;
    local_session_id: string;
    lesson_title: string;
    subject: string;
    class_name: string;
  } | null;
}> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 20_000,
    body: {
      action: 'classroom_recording_rename',
      ...(params.recordingId ? { recording_id: params.recordingId } : {}),
      ...(params.localSessionId ? { local_session_id: params.localSessionId } : {}),
      lesson_title: params.lessonTitle,
      ...(params.subject !== undefined ? { subject: params.subject } : {}),
      ...(params.className !== undefined ? { class_name: params.className } : {}),
    },
  });
}

export async function startClassroomBackgroundJob(
  workspaceId: string,
  params: {
    recordingId?: string;
    localSessionId?: string;
    forceAsr?: boolean;
  },
): Promise<{
  ok: boolean;
  queued: boolean;
  already_running?: boolean;
  recording_id: string;
  local_session_id: string;
  asr_model: string;
}> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 25_000,
    body: {
      action: 'classroom_start_background_job',
      ...(params.recordingId ? { recording_id: params.recordingId } : {}),
      ...(params.localSessionId ? { local_session_id: params.localSessionId } : {}),
      force_asr: params.forceAsr === true,
    },
  });
}

export interface ClassroomPostReviewResponse {
  ok: boolean;
  recording_id?: string | null;
  review_markdown: string;
  obsidian_markdown: string;
  narrative_summary?: string;
  signal_cards?: ClassroomSignalCard[];
  proposed_adaptations?: ClassroomAdaptiveDimension[];
  profile?: ClassroomTeacherProfile;
  reflection_id: string | null;
  artifact_id: string | null;
  asr_source: string;
  transcript_chars: number;
  tokens_used: number | null;
  privacy: string;
}

export async function generateClassroomPostReview(
  workspaceId: string,
  params: {
    recordingId?: string;
    localSessionId?: string;
    lessonTitle: string;
    subject?: string;
    className?: string;
    durationSec: number;
    liveTranscript: string;
    audioSlicesBase64?: string[];
    stages: { title: string; plannedMinutes: number; actualSeconds: number }[];
    checklist: { text: string; covered: boolean }[];
    acoustics: Record<string, unknown>;
    boardSnaps: { timestampSec: number; note?: string }[];
    autoDeleteAudioDays: number;
  },
): Promise<ClassroomPostReviewResponse> {
  return chatFetch<ClassroomPostReviewResponse>(workspaceId, {
    method: 'POST',
    timeoutMs: 110_000,
    body: {
      action: 'classroom_post_review',
      ...(params.recordingId ? { recording_id: params.recordingId } : {}),
      ...(params.localSessionId ? { local_session_id: params.localSessionId } : {}),
      lesson_title: params.lessonTitle,
      subject: params.subject ?? '',
      class_name: params.className ?? '',
      duration_sec: params.durationSec,
      live_transcript: params.liveTranscript,
      ...(params.audioSlicesBase64?.length ? { audio_slices_base64: params.audioSlicesBase64 } : {}),
      stages: params.stages,
      checklist: params.checklist,
      acoustics: params.acoustics,
      board_snaps: params.boardSnaps,
      auto_delete_audio_days: params.autoDeleteAudioDays,
    },
  });
}

// ============================================================================
// Question Bank MCP Connectors (菁优网 yoyoai & 21世纪教育 21cnjy)
// ============================================================================

export type QuestionBankProviderId = 'jyeoo' | '21cnjy';

export interface QuestionBankProviderStatus {
  id: QuestionBankProviderId;
  name: string;
  short_name: string;
  tagline: string;
  note: string;
  supports_api_key: boolean;
  connected: boolean;
  auth_mode: 'oauth' | 'api_key' | null;
  expires_at: string | null;
  connected_at: string | null;
  last_tested_at: string | null;
  last_error: string | null;
  tool_count: number;
  tools: { name: string; description: string }[];
}

export interface QuestionBankOAuthStartPayload {
  ok: boolean;
  provider: QuestionBankProviderId;
  authorize_url: string;
  redirect_uri: string;
  state: string;
  expires_in_sec: number;
}

export async function fetchQuestionBankStatuses(
  workspaceId: string,
): Promise<QuestionBankProviderStatus[]> {
  const res = await chatFetch<{ ok: boolean; providers: QuestionBankProviderStatus[] }>(
    workspaceId,
    {
      method: 'GET',
      query: { mode: 'question_banks' },
    },
  );
  return Array.isArray(res.providers) ? res.providers : [];
}

export async function startQuestionBankOAuth(
  workspaceId: string,
  provider: QuestionBankProviderId,
): Promise<QuestionBankOAuthStartPayload> {
  return chatFetch<QuestionBankOAuthStartPayload>(workspaceId, {
    method: 'POST',
    timeoutMs: 25_000,
    body: {
      action: 'question_bank_start_oauth',
      provider,
    },
  });
}

export async function exchangeQuestionBankOAuth(
  workspaceId: string,
  params: { provider: QuestionBankProviderId; code: string; state: string },
): Promise<{ ok: boolean; providers: QuestionBankProviderStatus[]; tool_count?: number }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 30_000,
    body: {
      action: 'question_bank_exchange_oauth',
      provider: params.provider,
      code: params.code,
      state: params.state,
    },
  });
}

export async function saveQuestionBankApiKeyMobile(
  workspaceId: string,
  params: { provider: QuestionBankProviderId; apiKey: string },
): Promise<{ ok: boolean; providers: QuestionBankProviderStatus[]; tool_count?: number }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 25_000,
    body: {
      action: 'question_bank_save_api_key',
      provider: params.provider,
      api_key: params.apiKey,
    },
  });
}

export async function saveQuestionBankClientCredentialsMobile(
  workspaceId: string,
  params: {
    provider: QuestionBankProviderId;
    authMode: 'oauth' | 'api_key';
    clientId?: string;
    redirectUri?: string;
    tokenEndpoint?: string;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: string | null;
    scope?: string | null;
    apiKey?: string;
    tools?: { name: string; description: string; inputSchema?: Record<string, unknown> }[];
  },
): Promise<{ ok: boolean; providers: QuestionBankProviderStatus[]; tool_count?: number }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 25_000,
    body: {
      action: 'question_bank_save_client_credentials',
      provider: params.provider,
      auth_mode: params.authMode,
      ...(params.clientId ? { client_id: params.clientId } : {}),
      ...(params.redirectUri ? { redirect_uri: params.redirectUri } : {}),
      ...(params.tokenEndpoint ? { token_endpoint: params.tokenEndpoint } : {}),
      ...(params.accessToken ? { access_token: params.accessToken } : {}),
      ...(params.refreshToken ? { refresh_token: params.refreshToken } : {}),
      expires_at: params.expiresAt ?? null,
      scope: params.scope ?? null,
      ...(params.apiKey ? { api_key: params.apiKey } : {}),
      ...(params.tools ? { tools: params.tools } : {}),
    },
  });
}

export async function testQuestionBankMobile(
  workspaceId: string,
  provider: QuestionBankProviderId,
): Promise<{ ok: boolean; providers: QuestionBankProviderStatus[]; tool_count?: number }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 25_000,
    body: {
      action: 'question_bank_test',
      provider,
    },
  });
}

export async function disconnectQuestionBankMobile(
  workspaceId: string,
  provider: QuestionBankProviderId,
): Promise<{ ok: boolean; providers: QuestionBankProviderStatus[] }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    body: {
      action: 'question_bank_disconnect',
      provider,
    },
  });
}

export interface OpenQuestionItem {
  id: string;
  index: number;
  title: string;
  stem: string;
  answer: string;
  question_type: string;
  difficulty: string;
  source_title: string;
  source_url: string;
}

export interface OpenQuestionCitation {
  title: string;
  url: string;
}

export interface OpenQuestionSearchResult {
  ok: boolean;
  query: string;
  grade?: string;
  subject?: string;
  question_type?: string;
  difficulty?: string;
  questions: OpenQuestionItem[];
  summary: string;
  open_citations: OpenQuestionCitation[];
  citations: OpenQuestionCitation[];
  skipped_gated_domains: number;
  login_required: false;
  ms?: number;
}

export async function searchOpenQuestionsMobile(
  workspaceId: string,
  params: {
    query: string;
    grade?: string;
    subject?: string;
    question_type?: string;
    difficulty?: string;
    count?: number;
  },
): Promise<OpenQuestionSearchResult> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 45_000,
    body: {
      action: 'open_question_search',
      query: params.query,
      grade: params.grade || '',
      subject: params.subject || '',
      question_type: params.question_type || '',
      difficulty: params.difficulty || '',
      count: params.count ?? 5,
    },
  });
}

export interface DeviceMcpClaimPayload {
  request_id: string;
  provider: QuestionBankProviderId;
  mcp_url: string;
  mcp_method: 'tools/list' | 'tools/call';
  tool_name: string | null;
  tool_args: Record<string, unknown>;
  auth_headers: Record<string, string>;
  oauth_refresh: {
    client_id: string;
    token_endpoint: string;
    refresh_token: string;
    redirect_uri: string;
  } | null;
}

export async function claimDeviceMcpCall(
  workspaceId: string,
  runtimeId: string,
): Promise<{ ok: boolean; claimed: DeviceMcpClaimPayload | null }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 12_000,
    body: {
      action: 'device_mcp_claim',
      runtime_id: runtimeId,
    },
  });
}

export async function completeDeviceMcpCall(
  workspaceId: string,
  params: {
    requestId: string;
    ok: boolean;
    responseJson?: Record<string, unknown>;
    errorMessage?: string;
    refreshedOAuth?: {
      access_token: string;
      refresh_token?: string;
      expires_at: string | null;
      scope: string | null;
    } | null;
  },
): Promise<{ ok: boolean }> {
  return chatFetch(workspaceId, {
    method: 'POST',
    timeoutMs: 15_000,
    body: {
      action: 'device_mcp_complete',
      request_id: params.requestId,
      ok: params.ok,
      ...(params.responseJson ? { response_json: params.responseJson } : {}),
      ...(params.errorMessage ? { error_message: params.errorMessage } : {}),
      ...(params.refreshedOAuth ? { refreshed_oauth: params.refreshedOAuth } : {}),
    },
  });
}
