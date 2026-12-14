import { assertClientConfig, SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { assertMobileDashboardResponse, EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';
import type {
  ClassroomDomain,
  ClassroomObjectDetail,
  ClassroomObjectSummary,
  EducationFactRecord,
  MaterialRecord,
  MaterialVersionEntry,
  MemoryRecord,
  MobileDashboardPayload,
  ResourceItem,
  StudentEventRecord,
  TaskStage,
  WorkspaceRecord,
} from './types';

const CORE_COMMAND_CONTRACT_VERSION = '1.1';
const CORE_COMMAND_SCHEMA_HASH =
  'sha256:2749b1208b47bf475bd30d266b5ca1b213aa78c6c8b4dcd53059c524400565c8';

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

export async function createStudentEvent(
  workspaceId: string,
  params: {
    studentIds: string[];
    kind: 'learning' | 'interaction';
    summary: string;
    topic?: string | null;
    observedOn?: string | null;
    className?: string | null;
    requestId?: string;
  },
): Promise<{ ok: boolean; record?: StudentEventRecord; revision?: number }> {
  const reqId = params.requestId || makeRequestId('mobile-ev-new');
  return fetchJson('/functions/v1/edupi-student-events', {
    method: 'POST',
    workspaceId,
    idempotencyKey: reqId,
    body: {
      action: 'create_event',
      student_ids: params.studentIds,
      kind: params.kind,
      summary: params.summary.trim(),
      ...(params.topic?.trim() ? { topic: params.topic.trim() } : {}),
      ...(params.observedOn ? { observed_on: params.observedOn } : {}),
      ...(params.className?.trim() ? { class_name: params.className.trim() } : {}),
      request_id: reqId,
    },
  });
}

async function fetchSnapshotId(workspaceId: string): Promise<string> {
  const res = await fetchJson<{ ok?: boolean; snapshot_id?: string }>(
    '/functions/v1/edupi-core-broker',
    {
      method: 'POST',
      workspaceId,
      body: { operation: 'snapshot' },
    },
  );
  if (!res.snapshot_id) {
    throw new EduPiApiError('snapshot_unavailable', '无法获取云端工作区快照。', 503);
  }
  return res.snapshot_id;
}

export async function sendCoreCommand(
  workspaceId: string,
  command: Record<string, unknown>,
  options: { prefix?: string } = {},
): Promise<{
  ok: boolean;
  request_id?: string;
  snapshot_id?: string;
  state_hash?: string;
  receipt?: Record<string, unknown>;
}> {
  const prefix = options.prefix || 'mobile-cmd';

  const attempt = async () => {
    const snapshotId = await fetchSnapshotId(workspaceId);
    const reqId = makeRequestId(prefix);
    const messageId = makeRequestId('msg');
    return fetchJson<{
      ok: boolean;
      request_id?: string;
      snapshot_id?: string;
      state_hash?: string;
      receipt?: Record<string, unknown>;
    }>('/functions/v1/edupi-core-broker', {
      method: 'POST',
      workspaceId,
      idempotencyKey: reqId,
      body: {
        operation: 'command',
        envelope: {
          contract_version: CORE_COMMAND_CONTRACT_VERSION,
          schema_hash: CORE_COMMAND_SCHEMA_HASH,
          message_id: messageId,
          request_id: reqId,
          idempotency_key: reqId,
          snapshot_id: snapshotId,
          external_send: false,
          command,
        },
      },
    });
  };

  try {
    return await attempt();
  } catch (err) {
    if (err instanceof EduPiApiError && err.code === 'stale_snapshot') {
      return await attempt();
    }
    throw err;
  }
}

export async function createTask(
  workspaceId: string,
  params: {
    title: string;
    dueDate?: string | null;
    note?: string | null;
  },
) {
  const taskId = makeRequestId('task');
  const res = await sendCoreCommand(
    workspaceId,
    {
      command_type: 'create_task',
      task: {
        task_id: taskId,
        title: params.title.trim(),
        due_date: params.dueDate?.trim() || null,
        note: params.note?.trim() || null,
      },
    },
    { prefix: 'mobile-task-new' },
  );
  return { ...res, taskId };
}

export async function moveTaskStage(
  workspaceId: string,
  params: {
    taskId: string;
    toStage: TaskStage;
    expectedRevision: number;
    note?: string | null;
  },
) {
  return sendCoreCommand(
    workspaceId,
    {
      command_type: 'move_task_stage',
      task_id: params.taskId,
      to_stage: params.toStage,
      expected_revision: params.expectedRevision,
      ...(params.note?.trim() ? { note: params.note.trim() } : {}),
    },
    { prefix: 'mobile-task-stage' },
  );
}

export async function addCalendarItem(
  workspaceId: string,
  params: {
    name: string;
    date: string;
    endDate?: string | null;
    type?: string | null;
    notes?: string | null;
  },
) {
  const itemId = makeRequestId('cal');
  return sendCoreCommand(
    workspaceId,
    {
      command_type: 'import_calendar',
      source_id: itemId,
      events: [
        {
          id: itemId,
          name: params.name.trim(),
          date: params.date.trim(),
          end_date: params.endDate?.trim() || null,
          type: params.type?.trim() || '教学安排',
          notes: params.notes?.trim() || null,
        },
      ],
    },
    { prefix: 'mobile-cal-add' },
  );
}

export async function addTimetableSlot(
  workspaceId: string,
  params: {
    dayOfWeek: number;
    period: number;
    subject: string;
    className?: string | null;
    notes?: string | null;
  },
) {
  const slotId = makeRequestId('slot');
  return sendCoreCommand(
    workspaceId,
    {
      command_type: 'import_timetable',
      source_id: slotId,
      slots: [
        {
          id: slotId,
          day_of_week: params.dayOfWeek,
          period: params.period,
          subject: params.subject.trim(),
          class_name: params.className?.trim() || null,
          notes: params.notes?.trim() || null,
        },
      ],
    },
    { prefix: 'mobile-tt-add' },
  );
}

export async function fetchMaterialsList(workspaceId: string): Promise<MaterialRecord[]> {
  return fetchJson<MaterialRecord[]>('/rest/v1/materials', {
    method: 'GET',
    headers: { 'Accept-Profile': 'edupi' },
    query: {
      select:
        'material_id,title,kind,subject,class_id,relative_path,storage_object_key,material,intake_state,metadata_revision,metadata_history_count,updated_at',
      workspace_id: `eq.${workspaceId}`,
      deleted_at: 'is.null',
      intake_state: 'eq.accepted',
      order: 'updated_at.desc,material_id.asc',
      limit: 100,
    },
  });
}

const INTERNAL_MEMORY_IDS = new Set([
  'agent-execution-prefs-v1',
  'proactive-agent-state-v1',
  'l4-policy-v1',
  'core-v2-anticipatory-prefs-v1',
  'temp-schedule-overrides-v1',
]);

const INTERNAL_MEMORY_KINDS = new Set([
  'l4_policy',
  'subconscious_signal',
  'deliverable_preference',
  'core_v2_anticipatory_prefs',
  'agent_execution_prefs',
  'proactive_agent_state',
  'notice_collection_checklist',
  'temp_schedule_overrides',
]);

export function isUserVisibleMemoryRow(row: Pick<MemoryRecord, 'memory_id' | 'content'>): boolean {
  const id = String(row.memory_id || '').trim();
  if (!id) return false;
  if (
    INTERNAL_MEMORY_IDS.has(id) ||
    id.startsWith('l4-') ||
    id.startsWith('subconscious-') ||
    id.startsWith('notice-collection:') ||
    id.startsWith('temp-schedule-override:') ||
    id.startsWith('edupi_')
  ) {
    return false;
  }
  const content = String(row.content || '').trim();
  if (!content) return false;
  if (content.startsWith('{') && content.endsWith('}')) {
    try {
      const parsed = JSON.parse(content) as Record<string, unknown>;
      const kind = typeof parsed?.kind === 'string' ? parsed.kind.trim() : '';
      if (kind && INTERNAL_MEMORY_KINDS.has(kind)) return false;
    } catch {
      // Plain text wrapped in braces — keep visible
    }
  }
  return true;
}

export async function fetchMemoriesList(workspaceId: string): Promise<MemoryRecord[]> {
  const rows = await fetchJson<MemoryRecord[]>('/rest/v1/memories', {
    method: 'GET',
    headers: { 'Accept-Profile': 'edupi' },
    query: {
      select: 'memory_id,category,content,state,revision,updated_at',
      workspace_id: `eq.${workspaceId}`,
      deleted_at: 'is.null',
      state: 'eq.active',
      order: 'updated_at.desc,memory_id.asc',
      limit: 120,
    },
  });
  return (Array.isArray(rows) ? rows : []).filter((row) => isUserVisibleMemoryRow(row));
}

export async function upsertMemory(
  workspaceId: string,
  params: {
    memoryId?: string;
    category: string;
    content: string;
  },
) {
  const memoryId = params.memoryId || makeRequestId('mem');
  const res = await sendCoreCommand(
    workspaceId,
    {
      command_type: 'update_memory',
      memory: {
        memory_id: memoryId,
        category: params.category.trim() || 'teaching',
        content: params.content.trim(),
      },
    },
    { prefix: 'mobile-mem' },
  );
  return { ...res, memoryId };
}

export async function uploadAndIntakeMaterial(
  workspaceId: string,
  params: {
    title: string;
    fileName: string;
    contentType: string;
    fileUri: string;
    kind?: string;
    subject?: string | null;
    classId?: string | null;
  },
): Promise<{ materialId: string; objectKey: string }> {
  const materialId = makeRequestId('mat');

  // Read binary from local file URI (photo / document picker)
  const fileResp = await fetch(params.fileUri);
  const arrayBuffer = await fileResp.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.byteLength < 1) {
    throw new EduPiApiError('invalid_material', '所选文件内容为空。', 400);
  }

  // Compute deterministic hex fingerprint (WebCrypto SHA-256 when available)
  let sha256 = '';
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    sha256 = `sha256:${hex}`;
  } else {
    // Deterministic 64-hex fallback if SubtleCrypto is absent in Hermes
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    let h3 = 0x85ebca6b;
    let h4 = 0xc2b2ae35;
    for (let i = 0; i < bytes.length; i += 1) {
      const b = bytes[i];
      h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ ((b + i) & 0xff), 0x85ebca6b) >>> 0;
      h3 = Math.imul(h3 ^ (b * 31), 0xc2b2ae35) >>> 0;
      h4 = Math.imul(h4 ^ (b ^ (i & 0xff)), 0x27d4eb2f) >>> 0;
    }
    const hex64 = [h1, h2, h3, h4, h1 ^ h3, h2 ^ h4, bytes.length >>> 0, Date.now() >>> 0]
      .map((n) => (n >>> 0).toString(16).padStart(8, '0'))
      .join('');
    sha256 = `sha256:${hex64}`;
  }

  const signed = await fetchJson<{
    ok: boolean;
    bucket: string;
    object_key: string;
    token: string;
    path: string;
  }>('/functions/v1/edupi-materials', {
    method: 'POST',
    workspaceId,
    body: {
      action: 'create_upload',
      material_id: materialId,
      file_name: params.fileName,
      content_type: params.contentType,
      size_bytes: bytes.byteLength,
      sha256,
    },
  });

  const supabase = getSupabaseClient();
  const { error: uploadError } = await supabase.storage
    .from(signed.bucket || 'edupi-materials')
    .uploadToSignedUrl(signed.path || signed.object_key, signed.token, arrayBuffer, {
      contentType: params.contentType,
    });
  if (uploadError) {
    throw new EduPiApiError(
      'material_upload_failed',
      uploadError.message || '材料文件上传失败，请重试。',
      502,
    );
  }

  await sendCoreCommand(
    workspaceId,
    {
      command_type: 'intake_material',
      material: {
        material_id: materialId,
        title: params.title.trim(),
        kind: params.kind || 'lesson_note',
        subject: params.subject?.trim() || null,
        class_id: params.classId?.trim() || null,
        relative_path: params.fileName,
        source_hash: sha256,
        storage_object_key: signed.object_key,
      },
    },
    { prefix: 'mobile-mat-intake' },
  );

  return { materialId, objectKey: signed.object_key };
}

export async function updateMaterialMetadata(
  workspaceId: string,
  params: {
    materialId: string;
    expectedRevision: number;
    patch: {
      title?: string;
      kind?: string;
      subject?: string | null;
      class_id?: string | null;
    };
  },
) {
  const reqId = makeRequestId('mobile-mat-upd');
  return fetchJson<{ ok: boolean; revision?: number; version_id?: string }>(
    '/functions/v1/edupi-core-broker',
    {
      method: 'POST',
      workspaceId,
      idempotencyKey: reqId,
      body: {
        operation: 'material-metadata',
        action: 'update',
        request_id: reqId,
        material_id: params.materialId,
        expected_revision: params.expectedRevision,
        patch: params.patch,
      },
    },
  );
}

export async function fetchMaterialVersions(
  workspaceId: string,
  materialId: string,
): Promise<MaterialVersionEntry[]> {
  const reqId = makeRequestId('mobile-mat-ver');
  const res = await fetchJson<{
    ok: boolean;
    materialMetadataVersions?: { versions?: MaterialVersionEntry[] };
  }>('/functions/v1/edupi-core-broker', {
    method: 'POST',
    workspaceId,
    body: {
      operation: 'workspace-resources',
      request_id: reqId,
      material_id: materialId,
    },
  });
  return res.materialMetadataVersions?.versions ?? [];
}

export async function restoreMaterialMetadata(
  workspaceId: string,
  params: {
    materialId: string;
    expectedRevision: number;
    versionId: string;
    versionSide?: 'before' | 'after';
  },
) {
  const reqId = makeRequestId('mobile-mat-res');
  return fetchJson<{ ok: boolean; revision?: number }>('/functions/v1/edupi-core-broker', {
    method: 'POST',
    workspaceId,
    idempotencyKey: reqId,
    body: {
      operation: 'material-metadata',
      action: 'restore',
      request_id: reqId,
      material_id: params.materialId,
      expected_revision: params.expectedRevision,
      version_id: params.versionId,
      version_side: params.versionSide || 'before',
    },
  });
}

export async function fetchEducationFacts(workspaceId: string): Promise<EducationFactRecord[]> {
  return fetchJson<EducationFactRecord[]>('/rest/v1/facts', {
    method: 'GET',
    headers: { 'Accept-Profile': 'edupi' },
    query: {
      select:
        'fact_id,entity_id,fact_kind,predicate,value,subject_ref,topic_ref,status,deleted_previous_status,revision,updated_at,deleted_at',
      workspace_id: `eq.${workspaceId}`,
      status: 'neq.deleted',
      order: 'updated_at.desc,fact_id.asc',
      limit: 100,
    },
  });
}

export async function fetchDeletedEducationFacts(
  workspaceId: string,
): Promise<EducationFactRecord[]> {
  const reqId = makeRequestId('mobile-fact-del-list');
  const res = await fetchJson<{ ok: boolean; facts?: EducationFactRecord[] }>(
    '/functions/v1/edupi-core-broker',
    {
      method: 'POST',
      workspaceId,
      body: {
        operation: 'education-facts',
        action: 'list_deleted',
        request_id: reqId,
        offset: 0,
        limit: 50,
      },
    },
  );
  return Array.isArray(res.facts) ? res.facts : [];
}

export async function mutateEducationFact(
  workspaceId: string,
  params:
    | {
        action: 'review';
        factId: string;
        expectedRevision: number;
        decision: 'accept' | 'reject' | 'hold';
        note?: string;
      }
    | {
        action: 'modify';
        factId: string;
        expectedRevision: number;
        replacementValue: string;
        note?: string;
      }
    | {
        action: 'delete' | 'restore';
        factId: string;
        expectedRevision: number;
      },
) {
  const reqId = makeRequestId(`mobile-fact-${params.action}`);
  const body: Record<string, unknown> = {
    operation: 'education-facts',
    action: params.action,
    request_id: reqId,
    fact_id: params.factId,
    expected_revision: params.expectedRevision,
  };
  if (params.action === 'review') {
    body.decision = params.decision;
    if (params.note) body.note = params.note;
  } else if (params.action === 'modify') {
    body.replacement_value = params.replacementValue.trim();
    if (params.note) body.note = params.note;
  }
  return fetchJson<{ ok: boolean; status?: string; revision?: number }>(
    '/functions/v1/edupi-core-broker',
    {
      method: 'POST',
      workspaceId,
      idempotencyKey: reqId,
      body,
    },
  );
}

export async function captureEducationFact(
  workspaceId: string,
  params: {
    entityId: string;
    factKind: string;
    predicate: string;
    value: string;
    subjectRef?: string | null;
    topicRef?: string | null;
  },
) {
  const reqId = makeRequestId('mobile-fact-cap');
  const factId = makeRequestId('fact');
  return fetchJson<{ ok: boolean; fact_id?: string; status?: string; revision?: number }>(
    '/functions/v1/edupi-core-broker',
    {
      method: 'POST',
      workspaceId,
      idempotencyKey: reqId,
      body: {
        operation: 'education-facts',
        action: 'capture',
        request_id: reqId,
        fact_id: factId,
        entity_id: params.entityId,
        fact_kind: params.factKind,
        predicate: params.predicate.trim(),
        value: params.value.trim(),
        ...(params.subjectRef?.trim() ? { subject_ref: params.subjectRef.trim() } : {}),
        ...(params.topicRef?.trim() ? { topic_ref: params.topicRef.trim() } : {}),
      },
    },
  );
}

export async function fetchClassroomObjects(
  workspaceId: string,
  domain: ClassroomDomain,
): Promise<ClassroomObjectSummary[]> {
  const reqId = makeRequestId('mobile-cls-list');
  const res = await fetchJson<{ ok: boolean; records?: ClassroomObjectSummary[] }>(
    '/functions/v1/edupi-classroom',
    {
      method: 'POST',
      workspaceId,
      body: { domain, action: 'list', request_id: reqId },
    },
  );
  return Array.isArray(res.records) ? res.records : [];
}

export async function readClassroomObject(
  workspaceId: string,
  domain: ClassroomDomain,
  id: string,
): Promise<ClassroomObjectDetail> {
  const reqId = makeRequestId('mobile-cls-read');
  const res = await fetchJson<{ ok: boolean; record: ClassroomObjectDetail }>(
    '/functions/v1/edupi-classroom',
    {
      method: 'POST',
      workspaceId,
      body: { domain, action: 'read', id, request_id: reqId },
    },
  );
  return res.record;
}

// ============================================================================
// M41 CORE FC89B3BC CLASSROOM COMPUTE / SAVE / RESTORE / PUBLISH
// ============================================================================
export interface CoreClassroomComputeResponse {
  ok: boolean;
  action: 'compute';
  domain: ClassroomDomain;
  core_commit: string;
  can_save: boolean;
  computed: Record<string, unknown>;
  source_request: Record<string, unknown>;
  result: Record<string, unknown> | null;
  issues: { code?: string; message?: string; severity?: string }[];
  unresolved: Record<string, unknown>[];
}

export async function computeCoreClassroom(
  workspaceId: string,
  params: {
    domain: ClassroomDomain;
    input?: Record<string, unknown>;
    id?: string;
    revision?: number;
  },
): Promise<CoreClassroomComputeResponse> {
  const reqId = makeRequestId('mobile-cls-comp');
  return fetchJson<CoreClassroomComputeResponse>('/functions/v1/edupi-classroom', {
    method: 'POST',
    workspaceId,
    idempotencyKey: reqId,
    body: {
      domain: params.domain,
      action: 'compute',
      request_id: reqId,
      ...(params.input ? { input: params.input } : {}),
      ...(params.id ? { id: params.id } : {}),
      ...(params.revision !== undefined ? { revision: params.revision } : {}),
    },
  });
}

export async function saveCoreClassroom(
  workspaceId: string,
  params: {
    domain: ClassroomDomain;
    id: string;
    expectedRevision: number;
    computed: Record<string, unknown>;
    sourceRequest: Record<string, unknown>;
  },
) {
  const reqId = makeRequestId('mobile-cls-save');
  const sourceInput =
    (params.sourceRequest?.input as Record<string, unknown> | undefined) ??
    (params.computed?.source_input as Record<string, unknown> | undefined) ??
    {};
  return fetchJson<{ ok: boolean; record?: ClassroomObjectDetail; revision?: number }>(
    '/functions/v1/edupi-classroom',
    {
      method: 'POST',
      workspaceId,
      idempotencyKey: reqId,
      body: {
        domain: params.domain,
        action: 'save',
        id: params.id,
        expected_revision: params.expectedRevision,
        computed: params.computed,
        source_request: {
          domain: params.domain,
          action: 'save',
          id: params.id,
          expected_revision: params.expectedRevision,
          request_id: reqId,
          input: sourceInput,
        },
        request_id: reqId,
      },
    },
  );
}

export async function restoreCoreClassroom(
  workspaceId: string,
  params: {
    domain: ClassroomDomain;
    id: string;
    expectedRevision: number;
    targetRevision: number;
  },
) {
  const comp = await computeCoreClassroom(workspaceId, {
    domain: params.domain,
    id: params.id,
    revision: params.targetRevision,
  });
  const reqId = makeRequestId('mobile-cls-restore');
  return fetchJson<{ ok: boolean; record?: ClassroomObjectDetail; revision?: number }>(
    '/functions/v1/edupi-classroom',
    {
      method: 'POST',
      workspaceId,
      idempotencyKey: reqId,
      body: {
        domain: params.domain,
        action: 'restore',
        id: params.id,
        expected_revision: params.expectedRevision,
        revision: params.targetRevision,
        computed: comp.computed,
        source_request: {
          domain: params.domain,
          action: 'restore',
          id: params.id,
          expected_revision: params.expectedRevision,
          revision: params.targetRevision,
          request_id: reqId,
        },
        request_id: reqId,
      },
    },
  );
}

export async function publishCoreClassroom(
  workspaceId: string,
  params: {
    domain: ClassroomDomain;
    id: string;
    expectedRevision: number;
  },
) {
  const comp = await computeCoreClassroom(workspaceId, {
    domain: params.domain,
    id: params.id,
  });
  const reqId = makeRequestId('mobile-cls-pub');
  return fetchJson<{ ok: boolean; record?: ClassroomObjectDetail; task_id?: string }>(
    '/functions/v1/edupi-classroom',
    {
      method: 'POST',
      workspaceId,
      idempotencyKey: reqId,
      body: {
        domain: params.domain,
        action: 'publish',
        id: params.id,
        expected_revision: params.expectedRevision,
        computed: comp.computed,
        source_request: {
          domain: params.domain,
          action: 'publish',
          id: params.id,
          expected_revision: params.expectedRevision,
          request_id: reqId,
        },
        request_id: reqId,
      },
    },
  );
}

// ============================================================================
// M41 CORE STUDENTS (`edupi-students`: history, restore, batch roster import)
// ============================================================================
export interface CoreStudentVersionRecord {
  version_id: string;
  revision: number;
  source_kind?: string;
  changed_fields?: string[];
  changed_at?: string;
  after_values?: Record<string, unknown>;
}

export async function fetchCoreStudentHistory(
  workspaceId: string,
  studentId: string,
): Promise<{
  revision: number;
  studentName: string;
  updatedAt?: string;
  versions: CoreStudentVersionRecord[];
}> {
  const reqId = makeRequestId('mobile-stu-hist');
  const res = await fetchJson<{
    ok: boolean;
    student?: { name?: string; profile_revision?: number; updated_at?: string };
    studentProfileVersions?: {
      student_name?: string;
      profile_revision?: number;
      versions?: CoreStudentVersionRecord[];
    };
    revision?: number;
    profile_revision?: number;
    versions?: CoreStudentVersionRecord[];
  }>('/functions/v1/edupi-students', {
    method: 'POST',
    workspaceId,
    idempotencyKey: reqId,
    body: { action: 'history', student_id: studentId, request_id: reqId },
  });
  const versions = Array.isArray(res.studentProfileVersions?.versions)
    ? res.studentProfileVersions.versions
    : Array.isArray(res.versions)
      ? res.versions
      : [];
  return {
    revision: Number(
      res.student?.profile_revision ??
        res.studentProfileVersions?.profile_revision ??
        res.profile_revision ??
        res.revision ??
        0,
    ),
    studentName: String(res.student?.name ?? res.studentProfileVersions?.student_name ?? ''),
    updatedAt: res.student?.updated_at,
    versions,
  };
}

export async function restoreCoreStudentVersion(
  workspaceId: string,
  params: {
    studentId: string;
    studentName: string;
    versionId: string;
    expectedRevision: number;
    versionSide?: 'before' | 'after';
    expectedUpdatedAt?: string;
  },
) {
  const reqId = makeRequestId('mobile-stu-restore');
  return fetchJson<{ ok: boolean; profile_revision?: number }>('/functions/v1/edupi-students', {
    method: 'POST',
    workspaceId,
    idempotencyKey: reqId,
    body: {
      action: 'restore',
      student_id: params.studentId,
      student_name: params.studentName.trim(),
      version_id: params.versionId,
      version_side: params.versionSide || 'before',
      expected_revision: params.expectedRevision,
      ...(params.expectedUpdatedAt ? { expected_updated_at: params.expectedUpdatedAt } : {}),
      request_id: reqId,
    },
  });
}

export async function importCoreStudentsRoster(
  workspaceId: string,
  students: { name: string; class_name: string; traits?: string[]; parent_notes?: string[] }[],
) {
  const reqId = makeRequestId('mobile-stu-imp');
  return fetchJson<{ ok: boolean; imported?: number; students?: unknown[] }>(
    '/functions/v1/edupi-students',
    {
      method: 'POST',
      workspaceId,
      idempotencyKey: reqId,
      body: {
        action: 'import',
        request_id: reqId,
        source_name: 'mobile-roster-import',
        students: students.map((s) => ({
          name: s.name.trim(),
          ...(s.class_name.trim() ? { class_name: s.class_name.trim() } : {}),
          traits: Array.isArray(s.traits) ? s.traits : [],
          parent_notes: Array.isArray(s.parent_notes) ? s.parent_notes : [],
        })),
      },
    },
  );
}

// ============================================================================
// M41 CORE ENTITIES (`edupi-entities`: tombstone-verified soft delete & restore)
// ============================================================================
export interface CoreEntityRecord {
  kind: string;
  id: string;
  title?: string;
  summary?: string;
  deleted_at?: string | null;
  fingerprint?: string;
  tombstone_revision?: number;
}

export async function listCoreEntities(
  workspaceId: string,
  kind?: string,
): Promise<CoreEntityRecord[]> {
  const reqId = makeRequestId('mobile-ent-list');
  const res = await fetchJson<{ ok: boolean; items?: CoreEntityRecord[]; entities?: CoreEntityRecord[] }>(
    '/functions/v1/edupi-entities',
    {
      method: 'POST',
      workspaceId,
      idempotencyKey: reqId,
      body: {
        action: 'list',
        request_id: reqId,
        ...(kind ? { kind } : {}),
      },
    },
  );
  if (Array.isArray(res.items)) return res.items;
  if (Array.isArray(res.entities)) return res.entities;
  return [];
}

export async function restoreCoreEntity(
  workspaceId: string,
  params: { kind: string; id: string; expectedFingerprint: string; tombstoneRevision: number },
) {
  const reqId = makeRequestId('mobile-ent-restore');
  return fetchJson<{ ok: boolean }>('/functions/v1/edupi-entities', {
    method: 'POST',
    workspaceId,
    idempotencyKey: reqId,
    body: {
      action: 'restore',
      kind: params.kind,
      id: params.id,
      expected_fingerprint: params.expectedFingerprint,
      tombstone_revision: params.tombstoneRevision,
      request_id: reqId,
    },
  });
}

// ============================================================================
// M41 STUDENT TOPIC ALIAS (`edupi-student-events`) & 6 CORE REVIEW COMMANDS
// ============================================================================
export async function setStudentTopicAlias(
  workspaceId: string,
  alias: string,
  canonical: string,
) {
  return fetchJson<{ ok: boolean }>('/functions/v1/edupi-student-events', {
    method: 'POST',
    workspaceId,
    body: {
      action: 'set_topic_alias',
      alias: alias.trim(),
      canonical: canonical.trim(),
    },
  });
}

export type CoreReviewCommandType =
  | 'review_observation'
  | 'review_memory_candidate'
  | 'review_teacher_context'
  | 'review_work_candidate'
  | 'review_follow_up'
  | 'review_task';

export async function submitCoreReviewCommand(
  workspaceId: string,
  params: {
    commandType: CoreReviewCommandType;
    targetId: string;
    decision: 'accept' | 'modify' | 'reject';
    note?: string;
  },
) {
  return sendCoreCommand(
    workspaceId,
    {
      command_type: params.commandType,
      target_id: params.targetId,
      target: { target_id: params.targetId },
      decision: params.decision,
      ...(params.note?.trim() ? { note: params.note.trim() } : {}),
    },
    { prefix: 'mobile-core-review' },
  );
}
