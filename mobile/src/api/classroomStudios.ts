import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';
import type {
  ClassroomStudioKind,
  CommentLintResult,
  CommentsStudioState,
  DutyStudioState,
  ParentMeetingState,
  PointsStudioState,
  SeatingStudioState,
} from '@/utils/classroomStudioLogic';

export interface ClassroomStudioRecord<T = Record<string, unknown>> {
  studio_id: string;
  class_name: string;
  kind: ClassroomStudioKind;
  schema_version: number;
  revision: number;
  source: string;
  snapshot_as_of: string | null;
  staleness?: {
    snapshotAsOf: string | null;
    ageDays: number | null;
    isStale: boolean;
  } | null;
  state_json: T;
  updated_at: string;
}

export interface ClassroomStudiosResponse {
  ok: true;
  classes: string[];
  active_class: string;
  studios: ClassroomStudioRecord[];
  external_send: false;
}

export class StudioApiError extends EduPiApiError {
  readonly lint?: CommentLintResult;
  readonly currentRevision?: number;
  readonly leakedCount?: number;

  constructor(
    code: string,
    message: string,
    status: number,
    extra?: {
      lint?: CommentLintResult;
      currentRevision?: number;
      leakedCount?: number;
    },
  ) {
    super(code, message, status);
    this.name = 'StudioApiError';
    this.lint = extra?.lint;
    this.currentRevision = extra?.currentRevision;
    this.leakedCount = extra?.leakedCount;
  }
}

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

async function requestStudio<T>(params: {
  method: 'GET' | 'POST';
  workspaceId: string;
  query?: string;
  body?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<T> {
  const url = `${SUPABASE_URL}/functions/v1/edupi-mobile-chat${params.query ? `?${params.query}` : ''}`;
  const runOnce = async (token: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 20_000);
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
        throw new StudioApiError('timeout', '请求超时，请稍后重试。', 504);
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
    throw new StudioApiError(
      String(parsed.code || parsed.error || 'request_failed'),
      String(parsed.message || parsed.error || `请求失败（HTTP ${resp.status}）`),
      resp.status,
      {
        lint: parsed.lint as CommentLintResult | undefined,
        currentRevision:
          typeof parsed.current_revision === 'number' ? parsed.current_revision : undefined,
        leakedCount:
          typeof parsed.leaked_count === 'number' ? parsed.leaked_count : undefined,
      },
    );
  }
  return parsed as T;
}

export function fetchClassroomStudios(
  workspaceId: string,
  className?: string,
): Promise<ClassroomStudiosResponse> {
  const qs = new URLSearchParams({ mode: 'classroom_studios' });
  if (className) qs.set('class_name', className);
  return requestStudio<ClassroomStudiosResponse>({
    method: 'GET',
    workspaceId,
    query: qs.toString(),
  });
}

export function initClassroomStudiosFromRoster(
  workspaceId: string,
  className: string,
): Promise<{ ok: true; class_name: string; created_kinds: string[]; student_count: number }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: { action: 'classroom_studio_init_from_roster', class_name: className },
  });
}

export function mutateClassroomPoints(
  workspaceId: string,
  params: {
    className: string;
    scope: 'student' | 'group';
    target: string;
    targets?: string[];
    delta: number;
    reason: string;
    expectedRevision?: number;
  },
): Promise<{ ok: true; studio: ClassroomStudioRecord<PointsStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_points_mutate',
      class_name: params.className,
      scope: params.scope,
      target: params.target,
      targets: params.targets,
      delta: params.delta,
      reason: params.reason,
      expected_revision: params.expectedRevision,
    },
  });
}

export function redeemClassroomPoints(
  workspaceId: string,
  params: {
    className: string;
    studentName: string;
    rewardId?: string;
    rewardName?: string;
    cost?: number;
    expectedRevision?: number;
  },
): Promise<{ ok: true; studio: ClassroomStudioRecord<PointsStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_points_redeem',
      class_name: params.className,
      student_name: params.studentName,
      reward_id: params.rewardId,
      reward_name: params.rewardName,
      cost: params.cost,
      expected_revision: params.expectedRevision,
    },
  });
}

export function undoClassroomPoints(
  workspaceId: string,
  params: { className: string; logId?: string; expectedRevision?: number },
): Promise<{ ok: true; studio: ClassroomStudioRecord<PointsStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_points_undo',
      class_name: params.className,
      log_id: params.logId,
      expected_revision: params.expectedRevision,
    },
  });
}

export function toggleClassroomDuty(
  workspaceId: string,
  params: {
    className: string;
    slotIndex: number;
    done?: boolean;
    note?: string;
    expectedRevision?: number;
  },
): Promise<{ ok: true; studio: ClassroomStudioRecord<DutyStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_duty_toggle',
      class_name: params.className,
      slot_index: params.slotIndex,
      done: params.done,
      note: params.note,
      expected_revision: params.expectedRevision,
    },
  });
}

export function swapClassroomDuty(
  workspaceId: string,
  params: {
    className: string;
    indexA: number;
    indexB: number;
    reason?: string;
    expectedRevision?: number;
  },
): Promise<{ ok: true; studio: ClassroomStudioRecord<DutyStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_duty_swap',
      class_name: params.className,
      index_a: params.indexA,
      index_b: params.indexB,
      reason: params.reason,
      expected_revision: params.expectedRevision,
    },
  });
}

export function swapClassroomSeats(
  workspaceId: string,
  params: {
    className: string;
    srcGi: number;
    srcPos: number;
    dstGi: number;
    dstPos: number;
    forceLocked?: boolean;
    expectedRevision?: number;
  },
): Promise<{ ok: true; studio: ClassroomStudioRecord<SeatingStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_seating_swap',
      class_name: params.className,
      src_gi: params.srcGi,
      src_pos: params.srcPos,
      dst_gi: params.dstGi,
      dst_pos: params.dstPos,
      force_locked: params.forceLocked,
      expected_revision: params.expectedRevision,
    },
  });
}

export function toggleClassroomSeatLock(
  workspaceId: string,
  params: { className: string; studentName: string; expectedRevision?: number },
): Promise<{ ok: true; locked: boolean; studio: ClassroomStudioRecord<SeatingStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_seating_toggle_lock',
      class_name: params.className,
      student_name: params.studentName,
      expected_revision: params.expectedRevision,
    },
  });
}

export function setClassroomSeatPodium(
  workspaceId: string,
  params: { className: string; podiumPos: 'top' | 'bottom'; expectedRevision?: number },
): Promise<{ ok: true; studio: ClassroomStudioRecord<SeatingStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_seating_set_podium',
      class_name: params.className,
      podium_pos: params.podiumPos,
      expected_revision: params.expectedRevision,
    },
  });
}

export function saveClassroomComment(
  workspaceId: string,
  params: {
    className: string;
    studentName: string;
    comment?: string;
    approved?: boolean;
    expectedRevision?: number;
  },
): Promise<{
  ok: true;
  lint: CommentLintResult;
  studio: ClassroomStudioRecord<CommentsStudioState>;
}> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_comment_save',
      class_name: params.className,
      student_name: params.studentName,
      comment: params.comment,
      approved: params.approved,
      expected_revision: params.expectedRevision,
    },
  });
}

export type TypedStudioMap = {
  points?: ClassroomStudioRecord<PointsStudioState>;
  duty?: ClassroomStudioRecord<DutyStudioState>;
  seating?: ClassroomStudioRecord<SeatingStudioState>;
  comments?: ClassroomStudioRecord<CommentsStudioState>;
  parent_meeting?: ClassroomStudioRecord<ParentMeetingState>;
};
