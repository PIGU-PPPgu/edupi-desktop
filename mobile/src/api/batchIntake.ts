import type { IngestReflexResult } from './classroomStudios';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';

export type BatchIntakeItemKind =
  | 'student_event'
  | 'points'
  | 'duty_substitute'
  | 'mentor_checkin'
  | 'task';

export interface BatchAmbiguousStudent {
  name: string;
  candidates: {
    student_id: string;
    name: string;
    class_name: string;
  }[];
}

export interface BatchIntakeDraftItem {
  id: string;
  kind: BatchIntakeItemKind;
  selected: boolean;
  source_clause: string;
  title: string;
  summary: string;
  class_name: string | null;
  confidence: 'high' | 'medium';
  needs_disambiguation: boolean;
  ambiguous_students?: BatchAmbiguousStudent[];
  warnings?: string[];
  event_kind?: 'learning' | 'interaction';
  topic?: string | null;
  observed_on?: string;
  student_ids?: string[];
  student_names?: string[];
  points_scope?: 'student' | 'group';
  points_target?: string;
  points_delta?: number;
  points_reason?: string;
  duty_date?: string;
  duty_slot_index?: number | null;
  duty_done?: boolean | null;
  duty_absent_name?: string | null;
  duty_substitute_name?: string | null;
  duty_note?: string;
  duty_fallback_to_task?: boolean;
  mentor_group_id?: string | null;
  mentor_action?: 'help' | 'question' | 'check_homework' | 'missed';
  mentor_question_ref?: string | null;
  mentor_note?: string;
  task_title?: string;
  task_due_date?: string;
  task_due_time?: string | null;
  task_note?: string;
  task_deliverables?: string[];
  group_notice_draft?: string | null;
}

export interface BatchIntakeParseResponse {
  ok: boolean;
  items: BatchIntakeDraftItem[];
  unparsed_clauses: string[];
  parser_mode: 'deterministic' | 'deterministic+llm';
  available_classes: string[];
  external_send: false;
}

export interface BatchIntakeCommitItemResult {
  id: string;
  kind: BatchIntakeItemKind;
  ok: boolean;
  skipped?: boolean;
  deduped?: boolean;
  code?: string;
  summary: string;
  error?: string;
  record_id?: string;
}

export interface BatchIntakeCommitResponse {
  ok: boolean;
  results: BatchIntakeCommitItemResult[];
  committed_count: number;
  failed_count: number;
  reflexes: IngestReflexResult[];
  external_send: false;
}

async function postBatchIntake<T>(
  workspaceId: string,
  body: Record<string, unknown>,
  timeoutMs = 25_000,
): Promise<T> {
  const supabase = getSupabaseClient();
  const getToken = async (forceRefresh: boolean) => {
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
  };

  const url = `${SUPABASE_URL}/functions/v1/edupi-mobile-chat`;
  const runOnce = async (token: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'x-edupi-workspace-id': workspaceId,
        },
        body: JSON.stringify(body),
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
        throw new EduPiApiError('timeout', '云端解析超时，请稍后重试。', 504);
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

export async function parseBatchHomeroomIntakeApi(
  workspaceId: string,
  params: {
    text: string;
    defaultClassName?: string | null;
    useLlmFallback?: boolean;
  },
): Promise<BatchIntakeParseResponse> {
  return postBatchIntake<BatchIntakeParseResponse>(
    workspaceId,
    {
      action: 'batch_intake_parse',
      text: params.text,
      ...(params.defaultClassName ? { default_class_name: params.defaultClassName } : {}),
      ...(params.useLlmFallback ? { use_llm_fallback: true } : {}),
    },
    params.useLlmFallback ? 30_000 : 18_000,
  );
}

export interface BatchIntakePhotoParseResponse extends BatchIntakeParseResponse {
  ocr_text?: string;
  normalized_text?: string;
}

export async function parseBatchIntakePhotoApi(
  workspaceId: string,
  params: {
    imageDataUrl: string;
    defaultClassName?: string | null;
    hint?: string;
  },
): Promise<BatchIntakePhotoParseResponse> {
  return postBatchIntake<BatchIntakePhotoParseResponse>(
    workspaceId,
    {
      action: 'batch_intake_parse_photo',
      image_data_url: params.imageDataUrl,
      ...(params.defaultClassName ? { default_class_name: params.defaultClassName } : {}),
      ...(params.hint ? { hint: params.hint } : {}),
    },
    38_000,
  );
}

export async function commitBatchHomeroomIntakeApi(
  workspaceId: string,
  params: {
    items: BatchIntakeDraftItem[];
    idempotencyKey?: string;
  },
): Promise<BatchIntakeCommitResponse> {
  return postBatchIntake<BatchIntakeCommitResponse>(
    workspaceId,
    {
      action: 'batch_intake_commit',
      items: params.items,
      ...(params.idempotencyKey ? { idempotency_key: params.idempotencyKey } : {}),
    },
    30_000,
  );
}
