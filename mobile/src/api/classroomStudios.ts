import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';
import type {
  ClassroomStudioKind,
  CommentLintResult,
  CommentsStudioState,
  DutyStudioState,
  MentorCheckinLog,
  MentorPairStudioState,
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

export type IngestReflexLevel = 'quiet' | 'nudge' | 'action';
export type IngestReflexSource =
  | 'student_event'
  | 'points'
  | 'mentor_pair'
  | 'duty'
  | 'document';
export type ReflexProposalKind =
  | 'swap_seating_pair'
  | 'create_followup_task'
  | 'append_comment_evidence'
  | 'award_points_delta';

export interface ReflexSeatingSwap {
  class_name: string;
  src_name: string;
  src_gi: number;
  src_pos: number;
  dst_name: string;
  dst_gi: number;
  dst_pos: number;
  delta_balance: number;
  reason: string;
}

export interface ReflexParentDraft {
  student_name: string;
  tone: 'gentle' | 'objective' | 'praise' | 'group_notice';
  title: string;
  body: string;
}

export interface ReflexProposal {
  id: string;
  kind: ReflexProposalKind;
  label: string;
  summary: string;
  payload: Record<string, unknown>;
}

export interface IngestReflexResult {
  ok: true;
  level: IngestReflexLevel;
  source: IngestReflexSource;
  class_name?: string | null;
  headline: string;
  summary: string;
  facts: string[];
  seating_swaps?: ReflexSeatingSwap[];
  parent_drafts?: ReflexParentDraft[];
  talking_points?: string[];
  proposals: ReflexProposal[];
  chain_id?: string | null;
  dedupe_key: string;
  external_send: false;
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
): Promise<{
  ok: true;
  studio: ClassroomStudioRecord<PointsStudioState>;
  reflex?: IngestReflexResult | null;
}> {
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
): Promise<{
  ok: true;
  studio: ClassroomStudioRecord<DutyStudioState>;
  reflex?: IngestReflexResult | null;
}> {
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

export function configureClassroomSeatingLayout(
  workspaceId: string,
  params: {
    className: string;
    layoutMode: 'group' | 'desk';
    colsPerRow: number;
    groupSize: number;
    groupCount?: number;
    podiumPos?: 'top' | 'bottom';
    mode: 'preserve' | 'balanced' | 'clear';
    markConfirmed?: boolean;
    expectedRevision?: number;
  },
): Promise<{ ok: true; studio: ClassroomStudioRecord<SeatingStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_seating_configure_layout',
      class_name: params.className,
      layout_mode: params.layoutMode,
      cols_per_row: params.colsPerRow,
      group_size: params.groupSize,
      group_count: params.groupCount,
      podium_pos: params.podiumPos,
      mode: params.mode,
      mark_confirmed: params.markConfirmed,
      expected_revision: params.expectedRevision,
    },
  });
}

export function confirmClassroomSeating(
  workspaceId: string,
  params: { className: string; confirmed?: boolean; expectedRevision?: number },
): Promise<{ ok: true; studio: ClassroomStudioRecord<SeatingStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_seating_confirm',
      class_name: params.className,
      confirmed: params.confirmed !== false,
      expected_revision: params.expectedRevision,
    },
  });
}

export function assignClassroomSeat(
  workspaceId: string,
  params: {
    className: string;
    studentIndex: number;
    dstGi: number;
    dstPos: number;
    expectedRevision?: number;
  },
): Promise<{ ok: true; studio: ClassroomStudioRecord<SeatingStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_seating_assign',
      class_name: params.className,
      student_index: params.studentIndex,
      dst_gi: params.dstGi,
      dst_pos: params.dstPos,
      expected_revision: params.expectedRevision,
    },
  });
}

export function syncClassroomMentorGroups(
  workspaceId: string,
  params: { className: string },
): Promise<{ ok: true; studio: ClassroomStudioRecord<MentorPairStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_mentor_sync_groups',
      class_name: params.className,
    },
  });
}

export function setClassroomMentorRoles(
  workspaceId: string,
  params: {
    className: string;
    groupIndex: number;
    mentors: string[];
    apprentices?: string[];
    expectedRevision?: number;
  },
): Promise<{ ok: true; studio: ClassroomStudioRecord<MentorPairStudioState> }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_mentor_set_roles',
      class_name: params.className,
      group_index: params.groupIndex,
      mentors: params.mentors,
      apprentices: params.apprentices,
      expected_revision: params.expectedRevision,
    },
  });
}

export function recordClassroomMentorCheckin(
  workspaceId: string,
  params: {
    className: string;
    groupIndex: number;
    rubricId: string;
    label: string;
    actor?: 'mentor' | 'apprentice' | 'both';
    actorName: string;
    partnerName?: string;
    topic?: string;
    delta?: number;
    syncPoints?: boolean;
    expectedRevision?: number;
  },
): Promise<{
  ok: true;
  entry: MentorCheckinLog;
  points_synced: boolean;
  studio: ClassroomStudioRecord<MentorPairStudioState>;
  reflex?: IngestReflexResult | null;
}> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_mentor_checkin',
      class_name: params.className,
      group_index: params.groupIndex,
      rubric_id: params.rubricId,
      label: params.label,
      actor: params.actor,
      actor_name: params.actorName,
      partner_name: params.partnerName,
      topic: params.topic,
      delta: params.delta,
      sync_points: params.syncPoints === true,
      expected_revision: params.expectedRevision,
    },
  });
}

export function undoClassroomMentorCheckin(
  workspaceId: string,
  params: {
    className: string;
    logId?: string;
    syncPoints?: boolean;
    expectedRevision?: number;
  },
): Promise<{
  ok: true;
  undone: MentorCheckinLog;
  studio: ClassroomStudioRecord<MentorPairStudioState>;
}> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_mentor_undo',
      class_name: params.className,
      log_id: params.logId,
      sync_points: params.syncPoints !== false,
      expected_revision: params.expectedRevision,
    },
  });
}

export function pushClassroomMentorEvidenceToComments(
  workspaceId: string,
  params: { className: string },
): Promise<{
  ok: true;
  appended_count: number;
  touched_students: number;
  studio: ClassroomStudioRecord<CommentsStudioState>;
}> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'classroom_mentor_push_comments',
      class_name: params.className,
    },
  });
}

export function generateClassroomCommentsAi(
  workspaceId: string,
  params: {
    className: string;
    studentName?: string;
    studentNames?: string[];
    tone?: 'warm' | 'strict';
    length?: 'short' | 'standard';
    force?: boolean;
    extraHint?: string;
  },
): Promise<{
  ok: true;
  studio: ClassroomStudioRecord<CommentsStudioState>;
  generated: { name: string; comment: string; low_evidence: boolean; lint: CommentLintResult | null }[];
  skipped_approved: string[];
  low_evidence_names: string[];
}> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    timeoutMs: 65_000,
    body: {
      action: 'classroom_comment_ai_generate',
      class_name: params.className,
      student_name: params.studentName,
      student_names: params.studentNames,
      tone: params.tone ?? 'warm',
      length: params.length ?? 'standard',
      force: params.force === true,
      extra_hint: params.extraHint,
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

export function evaluateIngestReflex(
  workspaceId: string,
  params:
    | {
        source?: 'student_event';
        eventId?: string | null;
        studentIds?: string[];
        studentNames?: string[];
        className?: string | null;
        kind?: string | null;
        summary: string;
        topic?: string | null;
        observedOn?: string | null;
      }
    | {
        source: 'document';
        title?: string | null;
        fileName?: string | null;
        text: string;
        className?: string | null;
        sourceRef?: string | null;
      },
): Promise<{ ok: true; reflex: IngestReflexResult; external_send: false }> {
  if (params.source === 'document') {
    return requestStudio({
      method: 'POST',
      workspaceId,
      timeoutMs: 12_000,
      body: {
        action: 'reflex_evaluate',
        source: 'document',
        title: params.title ?? undefined,
        file_name: params.fileName ?? undefined,
        text: params.text,
        class_name: params.className ?? undefined,
        source_ref: params.sourceRef ?? undefined,
      },
    });
  }
  return requestStudio({
    method: 'POST',
    workspaceId,
    timeoutMs: 12_000,
    body: {
      action: 'reflex_evaluate',
      source: 'student_event',
      event_id: params.eventId ?? undefined,
      student_ids: params.studentIds,
      student_names: params.studentNames,
      class_name: params.className ?? undefined,
      kind: params.kind ?? undefined,
      summary: params.summary,
      topic: params.topic ?? undefined,
      observed_on: params.observedOn ?? undefined,
    },
  });
}

export function executeReflexAction(
  workspaceId: string,
  params: {
    kind: ReflexProposalKind;
    payload: Record<string, unknown>;
    chainId?: string | null;
    proposalId?: string | null;
  },
): Promise<{ ok: true; kind: string; summary: string; external_send: false }> {
  return requestStudio({
    method: 'POST',
    workspaceId,
    body: {
      action: 'reflex_execute_action',
      kind: params.kind,
      payload: params.payload,
      chain_id: params.chainId ?? undefined,
      proposal_id: params.proposalId ?? undefined,
    },
  });
}

export type TypedStudioMap = {
  points?: ClassroomStudioRecord<PointsStudioState>;
  duty?: ClassroomStudioRecord<DutyStudioState>;
  seating?: ClassroomStudioRecord<SeatingStudioState>;
  comments?: ClassroomStudioRecord<CommentsStudioState>;
  parent_meeting?: ClassroomStudioRecord<ParentMeetingState>;
  mentor_pair?: ClassroomStudioRecord<MentorPairStudioState>;
};
