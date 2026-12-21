import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';

export type L4TriggerKind =
  | 'zhixue_homework_scan'
  | 'dingtalk_deadline'
  | 'desktop_file'
  | 'weak_signal_streak'
  | 'pre_class_prep';

export type L4ChainStatus =
  | 'detected'
  | 'notified'
  | 'in_progress'
  | 'follow_up_due'
  | 'resolved'
  | 'dismissed';

export type L4ProposalId =
  | 'sync_points'
  | 'generate_variant_pdf'
  | 'parent_drafts'
  | 'append_comment_evidence'
  | 'refresh_meeting_snapshot'
  | 'create_followup_task';

export type L4ProposalStatus = 'pending' | 'applied' | 'skipped' | 'undone';

export interface TieredStudentItem {
  name: string;
  studentId?: string;
  score?: number | null;
  scoreRate?: number | null;
  tier: string;
  action: string;
}

export interface HomeworkWeakTopicItem {
  topic: string;
  avgScoreRate: number | null;
  errorRate: number | null;
  lowCount: number;
}

export interface HomeworkStreakAlertItem {
  name: string;
  kind: 'consecutive_missing' | 'consecutive_low';
  count: number;
  recentTitles: string[];
  suggestion: string;
}

export interface HomeworkParentDraftItem {
  name: string;
  kind: 'missing' | 'retry';
  text: string;
}

export interface L4ActionChainFacts {
  homework_id?: string;
  homework_title?: string;
  deployed_at?: string;
  class_name?: string;
  subject_name?: string;
  total_count?: number;
  submitted_count?: number;
  missing_count?: number;
  submit_rate?: number;
  avg_score?: number | null;
  avg_score_rate?: number | null;
  missing_students?: TieredStudentItem[];
  retry_students?: TieredStudentItem[];
  focus_students?: TieredStudentItem[];
  excellent_students?: TieredStudentItem[];
  ok_students?: TieredStudentItem[];
  weak_topics?: HomeworkWeakTopicItem[];
  streak_alerts?: HomeworkStreakAlertItem[];
  snapshot_date?: string;
}

export interface L4ActionProposal {
  id: L4ProposalId;
  title: string;
  summary: string;
  status: L4ProposalStatus;
  weight: number;
  external_send: false;
  payload: Record<string, unknown>;
  result?: Record<string, unknown> | null;
  applied_at?: string | null;
}

export interface L4ActionChain {
  chain_id: string;
  trigger_kind: L4TriggerKind;
  source_ref: string;
  class_name: string;
  subject_name: string;
  title: string;
  summary: string;
  status: L4ChainStatus;
  priority: number;
  facts_json: L4ActionChainFacts;
  proposals_json: L4ActionProposal[];
  next_followup_at?: string | null;
  resolved_at?: string | null;
  updated_at: string;
}

export interface L4ProposalWeight {
  accepted_count: number;
  skipped_count: number;
  undone_count: number;
  weight: number;
}

export interface L4PerceptionSummary {
  inbox_count: number;
  last_desktop_sync_at: string | null;
  last_dingtalk_sync_at: string | null;
}

export interface L4ChainsResponse {
  ok: true;
  chains: L4ActionChain[];
  weights: Record<string, L4ProposalWeight>;
  latest_zhixue_sync: string | null;
  perception: L4PerceptionSummary;
  external_send: false;
}

export interface L4DetectChainsResponse {
  ok: true;
  created_count: number;
  total_chains: number;
  chains: L4ActionChain[];
  external_send: false;
}

export interface L4ExecuteProposalOptions {
  include_on_time?: boolean;
  excellent_delta?: number;
  on_time_delta?: number;
  missing_delta?: number;
  excluded_names?: string[];
}

export interface L4ExecuteProposalResponse {
  ok: true;
  chain: L4ActionChain;
  result: Record<string, unknown>;
  file_card?: string | null;
  external_send: false;
}

export interface L4UndoProposalResponse {
  ok: true;
  chain: L4ActionChain;
  reverted_count: number;
  external_send: false;
}

export interface L4ChainUpdateResponse {
  ok: true;
  chain: L4ActionChain;
  external_send: false;
}

export type BucketFolderFilter =
  | 'all'
  | 'materials'
  | 'deliverables'
  | 'recordings'
  | 'studios'
  | 'zhixue'
  | 'trash'
  | 'backups';

export interface BucketSpaceSummary {
  space_id: string;
  bucket_name: string;
  region: string;
  quota_bytes: number;
  used_bytes: number;
  unique_bytes: number;
  dedupe_saved_bytes: number;
  active_file_count: number;
  trashed_file_count: number;
  duplicate_file_count: number;
  native_space_dir_ready: boolean;
  last_indexed_at: string | null;
  last_backup_at: string | null;
  last_backup_key: string | null;
  last_backup_bytes: number | null;
  last_studio_snapshot_at: string | null;
}

export interface BucketFileItem {
  object_id: string;
  space_id: string;
  folder: string;
  title: string;
  file_name: string;
  storage_key: string;
  ext: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  is_duplicate: boolean;
  duplicate_of_key: string | null;
  formula_count: number;
  page_count: number | null;
  status: 'active' | 'trashed';
  previous_folder: string | null;
  trashed_at: string | null;
  version_num: number;
  tags_json: string[];
  preview_snippet: string;
  chunk_count: number;
  indexed_at: string;
  updated_at: string;
  signed_url?: string | null;
}

export interface BucketSearchHit {
  object_id: string;
  title: string;
  file_name: string;
  folder: string;
  storage_key: string;
  ext: string;
  mime_type: string;
  size_bytes: number;
  formula_count: number;
  tags: string[];
  score: number;
  matched_snippet: string;
  updated_at: string;
  signed_url?: string | null;
}

export interface BucketSpaceResponse {
  ok: true;
  space: BucketSpaceSummary | null;
  folder_counts: Record<string, number>;
  files: BucketFileItem[];
  hits: BucketSearchHit[] | null;
  external_send: false;
}

export interface BucketObjectMutationResponse {
  ok: true;
  file: BucketFileItem;
  space: BucketSpaceSummary | null;
  external_send: false;
}

export interface BucketQuotaResponse {
  ok: true;
  space: BucketSpaceSummary;
  external_send: false;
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

async function requestMobileEdge<T>(params: {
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
        throw new EduPiApiError('timeout', '请求超时，请稍后重试。', 504);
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
    throw new EduPiApiError(
      String(parsed.code || parsed.error || 'request_failed'),
      String(parsed.message || parsed.error || `请求失败（HTTP ${resp.status}）`),
      resp.status,
    );
  }
  return parsed as T;
}

export function fetchHomeworkActionChains(
  workspaceId: string,
  status: 'all' | 'active' | 'resolved' = 'active',
): Promise<L4ChainsResponse> {
  const qs = new URLSearchParams({ mode: 'l4_chains' });
  if (status) qs.set('status', status);
  return requestMobileEdge<L4ChainsResponse>({
    method: 'GET',
    workspaceId,
    query: qs.toString(),
  });
}

export function detectZhixueHomeworkChains(
  workspaceId: string,
  maxReports?: number,
): Promise<L4DetectChainsResponse> {
  return requestMobileEdge<L4DetectChainsResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: 45_000,
    body: {
      action: 'l4_detect_zhixue_chains',
      ...(typeof maxReports === 'number' ? { max_reports: maxReports } : {}),
    },
  });
}

export function executeHomeworkProposal(
  workspaceId: string,
  params: {
    chainId: string;
    proposalId: L4ProposalId;
    options?: L4ExecuteProposalOptions;
  },
): Promise<L4ExecuteProposalResponse> {
  return requestMobileEdge<L4ExecuteProposalResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: params.proposalId === 'generate_variant_pdf' ? 180_000 : 30_000,
    body: {
      action: 'l4_execute_proposal',
      chain_id: params.chainId,
      proposal_id: params.proposalId,
      ...(params.options ? { options: params.options } : {}),
    },
  });
}

export function undoHomeworkProposal(
  workspaceId: string,
  params: {
    chainId: string;
    proposalId?: 'sync_points';
  },
): Promise<L4UndoProposalResponse> {
  return requestMobileEdge<L4UndoProposalResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'l4_undo_proposal',
      chain_id: params.chainId,
      proposal_id: params.proposalId ?? 'sync_points',
    },
  });
}

export function skipHomeworkProposal(
  workspaceId: string,
  params: {
    chainId: string;
    proposalId: L4ProposalId;
  },
): Promise<L4ChainUpdateResponse> {
  return requestMobileEdge<L4ChainUpdateResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'l4_skip_proposal',
      chain_id: params.chainId,
      proposal_id: params.proposalId,
    },
  });
}

export function updateHomeworkChainStatus(
  workspaceId: string,
  params: {
    chainId: string;
    status: 'in_progress' | 'follow_up_due' | 'resolved' | 'dismissed';
    nextFollowupAt?: string | null;
  },
): Promise<L4ChainUpdateResponse> {
  return requestMobileEdge<L4ChainUpdateResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'l4_update_chain_status',
      chain_id: params.chainId,
      status: params.status,
      ...(params.nextFollowupAt !== undefined ? { next_followup_at: params.nextFollowupAt } : {}),
    },
  });
}

export function fetchBucketSpace(
  workspaceId: string,
  params?: {
    folder?: BucketFolderFilter;
    q?: string;
  },
): Promise<BucketSpaceResponse> {
  const qs = new URLSearchParams({ mode: 'bucket_space' });
  if (params?.folder) qs.set('folder', params.folder);
  const trimmedQ = params?.q?.trim();
  if (trimmedQ) qs.set('q', trimmedQ);
  return requestMobileEdge<BucketSpaceResponse>({
    method: 'GET',
    workspaceId,
    query: qs.toString(),
  });
}

export function trashBucketObject(
  workspaceId: string,
  objectId: string,
): Promise<BucketObjectMutationResponse> {
  return requestMobileEdge<BucketObjectMutationResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'bucket_trash_object',
      object_id: objectId,
    },
  });
}

export function restoreBucketObject(
  workspaceId: string,
  objectId: string,
): Promise<BucketObjectMutationResponse> {
  return requestMobileEdge<BucketObjectMutationResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'bucket_restore_object',
      object_id: objectId,
    },
  });
}

export function updateBucketQuota(
  workspaceId: string,
  quotaGb: number,
): Promise<BucketQuotaResponse> {
  return requestMobileEdge<BucketQuotaResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'bucket_update_quota',
      quota_gb: quotaGb,
    },
  });
}

// ============================================================================
// M90: Unified Student Knowledge & Relationship Graph Fusion + Coverage Radar
// ============================================================================

export type FusedGraphSource =
  | 'zhixue'
  | 'seating'
  | 'mentor'
  | 'duty'
  | 'points'
  | 'event'
  | 'profile'
  | 'recording'
  | 'grade_import';

export type KnowledgeMasteryLevel = 'weak' | 'developing' | 'solid';

export type RelationshipKind =
  | 'buddy_pair'
  | 'mentor_pair'
  | 'avoid_pair'
  | 'same_desk'
  | 'study_group'
  | 'duty_team'
  | 'peer_interaction';

export interface FusedKnowledgeItem {
  id: string;
  student_id: string;
  student_name: string;
  class_name: string;
  subject: string;
  topic: string;
  mastery: KnowledgeMasteryLevel;
  score_rate: number | null;
  summary: string;
  date: string | null;
  source: FusedGraphSource;
  source_label: string;
  raw_event_id?: string | null;
}

export interface FusedRelationshipEdge {
  id: string;
  student_a_id: string;
  student_a_name: string;
  student_b_id: string;
  student_b_name: string;
  class_name: string;
  relation_kind: RelationshipKind;
  relation_label: string;
  tone: 'supportive' | 'tense' | 'neutral';
  summary: string;
  group_label?: string | null;
  date: string | null;
  source: FusedGraphSource;
  source_label: string;
  raw_event_id?: string | null;
}

export interface FusedFamilyItem {
  id: string;
  student_id: string;
  student_name: string;
  class_name: string;
  contact_label: string;
  summary: string;
  date: string | null;
  source: 'parent_note' | 'event';
}

export interface StudentCoverageEntry {
  student_id: string;
  name: string;
  class_name: string;
  knowledge_count: number;
  relation_count: number;
  observation_count: number;
  family_count: number;
  avg_score_rate: number | null;
  traits: string[];
  last_observed_at: string | null;
  days_since_last_observation: number | null;
  is_quiet_blindspot: boolean;
}

export interface KnowledgeTopicSummary {
  topic: string;
  subject: string;
  weak_students: string[];
  developing_students: string[];
  solid_students: string[];
  avg_score_rate: number | null;
  source_count: number;
  peer_tutor_suggestions: { tutor: string; learner: string; reason: string }[];
}

export interface ClassCoverageRadar {
  total_students: number;
  knowledge_covered: number;
  relation_covered: number;
  observation_covered: number;
  family_covered: number;
  blindspot_count: number;
  source_breakdown: Record<string, number>;
  blindspot_students: StudentCoverageEntry[];
}

export interface FusedStudentGraphPayload {
  ok?: boolean;
  generated_at: string;
  class_filter: string;
  single_student_id: string | null;
  knowledge_items: FusedKnowledgeItem[];
  relationship_edges: FusedRelationshipEdge[];
  family_items: FusedFamilyItem[];
  topic_summaries: KnowledgeTopicSummary[];
  coverage_radar: ClassCoverageRadar;
  student_summaries: StudentCoverageEntry[];
}

export interface GraphBatchNoteEntry {
  student_id: string;
  student_name: string;
  class_name?: string;
  kind?: 'learning' | 'interaction' | 'family';
  topic?: string;
  summary?: string;
  tags?: string[];
}

export interface GraphBatchNoteResponse {
  ok: boolean;
  inserted_events: number;
  updated_profiles: number;
  updated_traits: number;
  extracted_count: number;
}

export function fetchFusedStudentGraph(
  workspaceId: string,
  params?: { className?: string; studentId?: string },
): Promise<FusedStudentGraphPayload> {
  const qs = new URLSearchParams({ mode: 'student_graph_fusion' });
  if (params?.className && params.className !== 'ALL') {
    qs.set('class_name', params.className);
  }
  if (params?.studentId) {
    qs.set('student_id', params.studentId);
  }
  return requestMobileEdge<FusedStudentGraphPayload>({
    method: 'GET',
    workspaceId,
    query: qs.toString(),
  });
}

export function submitGraphBatchNote(
  workspaceId: string,
  payload: {
    entries?: GraphBatchNoteEntry[];
    rawText?: string;
    sourceKind?: 'quick_note' | 'grade_import';
    defaultTopic?: string;
  },
): Promise<GraphBatchNoteResponse> {
  return requestMobileEdge<GraphBatchNoteResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'graph_batch_note',
      ...(payload.entries && payload.entries.length > 0 ? { entries: payload.entries } : {}),
      ...(payload.rawText?.trim() ? { raw_text: payload.rawText.trim() } : {}),
      ...(payload.sourceKind ? { source_kind: payload.sourceKind } : {}),
      ...(payload.defaultTopic ? { default_topic: payload.defaultTopic } : {}),
    },
  });
}

// M91: Personal Learning Remediation Prescription & Homework Photo-to-Graph APIs

export interface RemediationTopicItem {
  topic: string;
  subject: string;
  mastery: KnowledgeMasteryLevel;
  score_rate: number | null;
  summary: string;
  source_labels: string[];
  latest_date: string | null;
}

export interface RemediationTutorOption {
  tutor_name: string;
  topic: string;
  reason: string;
  source: 'topic_match' | 'supportive_edge';
}

export interface StudentRemediationPrescription {
  student_id: string;
  student_name: string;
  class_name: string;
  generated_at: string;
  urgency_level: 'high' | 'medium' | 'steady';
  avg_score_rate: number | null;
  diagnosis_headline: string;
  weak_topics: RemediationTopicItem[];
  developing_topics: RemediationTopicItem[];
  solid_topics: RemediationTopicItem[];
  safe_peer_tutor: RemediationTutorOption | null;
  avoid_peer_names: string[];
  remediation_steps: string[];
  remediation_pdf_prompt: string;
  data_coverage: {
    knowledge_count: number;
    relation_count: number;
    observation_count: number;
    family_count: number;
  };
}

export interface StudentRemediationResponse {
  ok: true;
  prescription: StudentRemediationPrescription;
  external_send: false;
}

export interface HomeworkPhotoDiagnosis {
  subject: string;
  topic: string;
  mastery: KnowledgeMasteryLevel;
  score_rate: number | null;
  error_patterns: string[];
  summary: string;
  next_step_tip: string;
  detected_student_name: string | null;
}

export interface GradePhotoToGraphResponse {
  ok: true;
  diagnosis: HomeworkPhotoDiagnosis;
  matched_student: { student_id: string; name: string; class_name: string } | null;
  inserted_events: number;
  updated_error_patterns: number;
  external_send: false;
}

export function fetchStudentRemediation(
  workspaceId: string,
  params: { studentId: string; className?: string },
): Promise<StudentRemediationResponse> {
  const qs = new URLSearchParams({
    mode: 'student_remediation',
    student_id: params.studentId,
  });
  if (params.className && params.className !== 'ALL') {
    qs.set('class_name', params.className);
  }
  return requestMobileEdge<StudentRemediationResponse>({
    method: 'GET',
    workspaceId,
    query: qs.toString(),
  });
}

export function gradePhotoToGraphApi(
  workspaceId: string,
  payload: {
    imageBase64?: string;
    imageDataUrl?: string;
    mimeType?: string;
    studentId?: string | null;
    studentName?: string | null;
    className?: string | null;
    note?: string | null;
  },
): Promise<GradePhotoToGraphResponse> {
  return requestMobileEdge<GradePhotoToGraphResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: 45_000,
    body: {
      action: 'grade_photo_to_graph',
      ...(payload.imageDataUrl ? { image_data_url: payload.imageDataUrl } : {}),
      ...(payload.imageBase64 ? { image_base64: payload.imageBase64 } : {}),
      ...(payload.mimeType ? { mime_type: payload.mimeType } : {}),
      ...(payload.studentId ? { student_id: payload.studentId } : {}),
      ...(payload.studentName ? { student_name: payload.studentName } : {}),
      ...(payload.className ? { class_name: payload.className } : {}),
      ...(payload.note?.trim() ? { note: payload.note.trim() } : {}),
    },
  });
}

// M92: Proactive Transparency Diary, Do-Not-Disturb Governance & Graph-Driven Smart Mentor Pairing

export interface ProactiveMutedEntityRule {
  target: string;
  reason: string;
  muted_at: string;
  expires_at: string | null;
}

export interface ProactiveDecisionLogEntry {
  at: string;
  decision: 'stay_silent' | 'notify' | 'blocked_by_guardrail';
  topic_key?: string | null;
  title?: string | null;
  reason: string;
}

export interface ProactiveTopicCooldownEntry {
  topic_key: string;
  entity_keys: string[];
  last_notified_at: string;
  cooldown_until: string;
  muted_until: string | null;
  last_title: string;
}

export interface ProactiveDomainFatigueEntry {
  domain: string;
  dismissed_streak: number;
  last_dismissed_at: string | null;
  muted_until: string | null;
}

export interface ProactiveTransparencyResponse {
  ok: true;
  daily_date: string;
  notified_today_count: number;
  daily_max: number;
  quiet_now: boolean;
  quiet_hours_label: string;
  last_checkin_at: string | null;
  last_notified_at: string | null;
  teacher_rules: string[];
  muted_entities: ProactiveMutedEntityRule[];
  recent_decisions: ProactiveDecisionLogEntry[];
  active_cooldowns: ProactiveTopicCooldownEntry[];
  active_entity_cooldowns_count?: number;
  blocked_guardrail_count?: number;
  fatigued_domains?: ProactiveDomainFatigueEntry[];
  external_send: false;
}

export interface ProactiveRuleMutateResponse {
  ok: boolean;
  teacher_rules?: string[];
  muted_entities?: ProactiveMutedEntityRule[];
  muted?: string;
  expires_at?: string | null;
}

export interface GraphMentorPairGroupProposal {
  groupIndex: number;
  groupLabel: string;
  members: string[];
  mentors: string[];
  apprentices: string[];
  complementary_topics: string[];
  reason: string;
}

export interface GraphMentorPairProposal {
  class_name: string;
  generated_at: string;
  total_students: number;
  avoid_pairs_respected: number;
  complementary_matches: number;
  buddy_matches: number;
  unpaired_names: string[];
  groups: GraphMentorPairGroupProposal[];
}

export interface SuggestMentorPairsResponse {
  ok: true;
  applied: boolean;
  proposal: GraphMentorPairProposal;
  studio?: unknown;
  external_send: false;
}

export function fetchProactiveTransparency(
  workspaceId: string,
): Promise<ProactiveTransparencyResponse> {
  return requestMobileEdge<ProactiveTransparencyResponse>({
    method: 'GET',
    workspaceId,
    query: 'mode=proactive_transparency',
  });
}

export function mutateProactiveRuleApi(
  workspaceId: string,
  payload: {
    op: 'add_rule' | 'remove_rule' | 'mute_entity' | 'unmute_entity' | 'reset_domain_fatigue';
    rule?: string;
    target?: string;
    reason?: string;
    days?: number | null;
  },
): Promise<ProactiveRuleMutateResponse> {
  return requestMobileEdge<ProactiveRuleMutateResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'proactive_rule_mutate',
      op: payload.op,
      ...(payload.rule ? { rule: payload.rule } : {}),
      ...(payload.target ? { target: payload.target } : {}),
      ...(payload.reason ? { reason: payload.reason } : {}),
      ...(typeof payload.days === 'number' ? { days: payload.days } : {}),
    },
  });
}

export function suggestGraphMentorPairsApi(
  workspaceId: string,
  params?: { className?: string; apply?: boolean },
): Promise<SuggestMentorPairsResponse> {
  return requestMobileEdge<SuggestMentorPairsResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: 30_000,
    body: {
      action: 'studio_suggest_mentor_pairs',
      ...(params?.className ? { class_name: params.className } : {}),
      apply: params?.apply === true,
    },
  });
}

// M93: Zero-Name Class Diagnosis Digest API

export interface ZeroNameTopicBand {
  topic: string;
  subject: string;
  weak_count: number;
  developing_count: number;
  solid_count: number;
  total_tracked: number;
  weak_ratio_pct: number;
  avg_score_rate: number | null;
  home_school_tip: string;
}

export interface ZeroNameClassDiagnosisDigest {
  class_name: string;
  generated_at: string;
  total_students: number;
  knowledge_covered: number;
  relation_covered: number;
  avg_class_score_rate: number | null;
  supportive_edges_count: number;
  top_weak_topics: ZeroNameTopicBand[];
  highlights: string[];
  home_school_actions: string[];
  markdown: string;
  expand_prompt: string;
  zero_name_verified: boolean;
  leaked_count: number;
}

export interface ZeroNameDigestResponse {
  ok: true;
  digest: ZeroNameClassDiagnosisDigest;
  external_send: false;
}

export function fetchClassZeroNameDigest(
  workspaceId: string,
  className?: string,
): Promise<ZeroNameDigestResponse> {
  const qs = new URLSearchParams({ mode: 'class_zero_name_digest' });
  if (className && className !== 'ALL') {
    qs.set('class_name', className);
  }
  return requestMobileEdge<ZeroNameDigestResponse>({
    method: 'GET',
    workspaceId,
    query: qs.toString(),
  });
}

// M94: Longitudinal Class Trends Radar & 60-Second Pre-Class On-Stage Brief API

export interface StudentTrendEntry {
  student_id: string;
  name: string;
  class_name: string;
  prev_avg: number;
  recent_avg: number;
  delta_pct: number;
  slope_per_exam?: number;
  ewma_score?: number;
  confidence?: number;
  consecutive_drops: number;
  is_middle_tier_hidden: boolean;
  latest_date: string;
  latest_topic: string;
  sparkline: number[];
  reason: string;
}

export interface StubbornTopicEntry {
  topic: string;
  subject: string;
  avg_score_pct: number | null;
  weak_count: number;
  repeat_appearances: number;
  sample_students: string[];
  teaching_tip: string;
}

export interface ClassLongitudinalTrendsPayload {
  class_name: string;
  generated_at: string;
  tracked_students: number;
  silent_slippers: StudentTrendEntry[];
  rising_stars: StudentTrendEntry[];
  stubborn_topics: StubbornTopicEntry[];
  summary_line: string;
}

export interface PreClassCallOnSuggestion {
  student_id: string;
  name: string;
  role: 'quiet_activate' | 'rising_praise' | 'gentle_foundation';
  role_label: string;
  question_level: string;
  reason: string;
}

export interface PreClassReviewTopic {
  topic: string;
  subject: string;
  weak_count: number;
  avg_score_pct: number | null;
  is_stubborn: boolean;
  tip: string;
}

export interface PreClassOnStageBrief {
  generated_at: string;
  class_name: string;
  subject: string;
  slot_label: string;
  is_today: boolean;
  period: number | null;
  day_of_week: number | null;
  notes: string;
  review_topics: PreClassReviewTopic[];
  call_on_suggestions: PreClassCallOnSuggestion[];
  call_on_pool?: {
    quiet: PreClassCallOnSuggestion[];
    praise: PreClassCallOnSuggestion[];
    foundation: PreClassCallOnSuggestion[];
  };
  warmup_title: string;
  warmup_outline: string;
  warmup_prompt: string;
  last_lesson_carryover: {
    title: string;
    date: string;
    summary: string;
  } | null;
}

export interface ClassTrendsAndPreClassResponse {
  ok: true;
  trends: ClassLongitudinalTrendsPayload;
  preclass_brief: PreClassOnStageBrief;
  active_temp_overrides_count?: number;
  temp_override_summary?: string;
  external_send: false;
}

export function fetchClassTrendsAndPreClass(
  workspaceId: string,
  className?: string,
): Promise<ClassTrendsAndPreClassResponse> {
  const qs = new URLSearchParams({ mode: 'class_trends_and_preclass' });
  if (className && className !== 'ALL') {
    qs.set('class_name', className);
  }
  return requestMobileEdge<ClassTrendsAndPreClassResponse>({
    method: 'GET',
    workspaceId,
    query: qs.toString(),
  });
}

// M95: 30s Multi-Student Voice Dispatcher (#6) & Graph-Driven Smart Seating Optimizer (#5)

export type VoiceActionCardKind =
  | 'graph_event'
  | 'points_delta'
  | 'mentor_checkin'
  | 'parent_note';

export interface VoiceActionCard {
  card_id: string;
  kind: VoiceActionCardKind;
  kind_label: string;
  student_ids: string[];
  student_names: string[];
  class_name: string;
  topic: string;
  summary: string;
  delta?: number | null;
  actor_name?: string | null;
  partner_name?: string | null;
  event_kind?: 'learning' | 'interaction' | 'family';
  is_weakness?: boolean;
  source_clause: string;
  checked: boolean;
}

export interface VoiceParseResponse {
  ok: true;
  cards: VoiceActionCard[];
  unmatched_clauses: string[];
  clauses_count: number;
  observed_on: string;
  external_send: false;
}

export interface VoiceCommitResponse {
  ok: true;
  committed: {
    graph_events: number;
    parent_notes: number;
    points_updates: number;
    mentor_checkins: number;
  };
  skipped: number;
  external_send: false;
}

export interface SeatingGraphSwapRecord {
  student_a: string;
  group_a_label: string;
  student_b: string;
  group_b_label: string;
  reason: string;
}

export interface SeatingGraphMetricsSnapshot {
  balance_score: number;
  avoid_violations: number;
  front_missed: number;
  academic_sd: number;
  buddy_together: number;
}

export interface OptimizeSeatingGraphResponse {
  ok: true;
  applied: boolean;
  improved: boolean;
  swaps: SeatingGraphSwapRecord[];
  before_metrics: SeatingGraphMetricsSnapshot;
  after_metrics: SeatingGraphMetricsSnapshot;
  locked_preserved: number;
  studio?: unknown;
  external_send: false;
}

export function parseMultiStudentVoiceApi(
  workspaceId: string,
  payload: { text: string; className?: string },
): Promise<VoiceParseResponse> {
  return requestMobileEdge<VoiceParseResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'voice_multi_student_parse',
      text: payload.text,
      ...(payload.className ? { class_name: payload.className } : {}),
    },
  });
}

export function commitMultiStudentVoiceApi(
  workspaceId: string,
  cards: VoiceActionCard[],
): Promise<VoiceCommitResponse> {
  return requestMobileEdge<VoiceCommitResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: 30_000,
    body: {
      action: 'voice_multi_student_commit',
      cards,
    },
  });
}

export function optimizeSeatingFromGraphApi(
  workspaceId: string,
  params: { className: string; apply?: boolean },
): Promise<OptimizeSeatingGraphResponse> {
  return requestMobileEdge<OptimizeSeatingGraphResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: 30_000,
    body: {
      action: 'studio_optimize_seating_from_graph',
      class_name: params.className,
      apply: params.apply === true,
    },
  });
}

// ---- M96 (#7 & #9): Comments Graph Enrichment + Class Audit/CSV + Agent Memory Governance ----

export interface ClassCommentDuplicatePair {
  student_a: string;
  student_b: string;
  similarity_pct: number;
}

export interface ClassCommentsAuditReport {
  class_name: string;
  total_students: number;
  drafted_count: number;
  approved_count: number;
  empty_count: number;
  hard_error_count: number;
  cross_name_error_count: number;
  redline_error_count: number;
  cliche_warning_count: number;
  pass_rate_pct: number;
  hard_error_students: { name: string; errors: string[] }[];
  duplicate_pairs: ClassCommentDuplicatePair[];
}

export interface CommentsSyncGraphResponse {
  ok: true;
  studio: unknown;
  enriched_students: number;
  added_bullets: number;
  external_send: false;
}

export interface CommentsAuditAllResponse {
  ok: true;
  audit: ClassCommentsAuditReport;
  csv_text: string;
  approved_only: boolean;
  external_send: false;
}

export type DefaultDocFormat = 'latex_pdf' | 'word_docx';

export interface AgentExecutionPrefs {
  default_doc_format: DefaultDocFormat;
  include_answer_key_by_default: boolean;
  auto_verify_math: boolean;
  direct_execute_without_asking: boolean;
  custom_execution_note: string;
  updated_at?: string | null;
}

export interface GovernedMemoryItem {
  memory_id: string;
  category: string;
  content: string;
  pinned: boolean;
  kind: string;
  updated_at: string;
  created_at: string;
}

export interface AgentMemoryGovernanceResponse {
  ok: true;
  memories: GovernedMemoryItem[];
  total_memories: number;
  execution_prefs: AgentExecutionPrefs;
  external_send: false;
}

export type AgentMemoryMutatePayload =
  | { op: 'update_prefs'; prefs: Partial<AgentExecutionPrefs> }
  | {
      op: 'add';
      content: string;
      category?: 'teaching' | 'class' | 'preferences' | 'semester' | 'school' | 'preference' | 'class_rule';
      pinned?: boolean;
    }
  | {
      op: 'update';
      memory_id: string;
      content?: string;
      category?: 'teaching' | 'class' | 'preferences' | 'semester' | 'school' | 'preference' | 'class_rule';
      pinned?: boolean;
    }
  | { op: 'delete'; memory_id: string };

export function syncCommentsFromGraphApi(
  workspaceId: string,
  className: string,
): Promise<CommentsSyncGraphResponse> {
  return requestMobileEdge<CommentsSyncGraphResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: 30_000,
    body: {
      action: 'classroom_comments_sync_graph',
      class_name: className,
    },
  });
}

export function auditClassCommentsApi(
  workspaceId: string,
  params: { className: string; approvedOnly?: boolean },
): Promise<CommentsAuditAllResponse> {
  return requestMobileEdge<CommentsAuditAllResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: 25_000,
    body: {
      action: 'classroom_comments_audit_all',
      class_name: params.className,
      approved_only: params.approvedOnly === true,
    },
  });
}

export function fetchAgentMemoryGovernance(
  workspaceId: string,
): Promise<AgentMemoryGovernanceResponse> {
  return requestMobileEdge<AgentMemoryGovernanceResponse>({
    method: 'GET',
    workspaceId,
    query: 'mode=agent_memory_governance',
  });
}

export function mutateAgentMemoryApi(
  workspaceId: string,
  payload: AgentMemoryMutatePayload,
): Promise<{
  ok: true;
  op: string;
  execution_prefs?: AgentExecutionPrefs;
  item?: GovernedMemoryItem;
  memory_id?: string;
  deleted?: boolean;
  external_send: false;
}> {
  return requestMobileEdge({
    method: 'POST',
    workspaceId,
    body: {
      action: 'agent_memory_mutate',
      ...payload,
    },
  });
}

// ---- M98 (#1 & #3): Score Sheet Whole-Class Intake + Recording -> Graph & Tonight 3-Tier Homework ----

export interface ScoreSheetParsedEntry {
  entry_id: string;
  raw_name: string;
  student_id: string | null;
  student_name: string;
  class_name: string;
  match_kind: 'exact' | 'fuzzy' | 'unmatched';
  score: number | null;
  score_pct: number | null;
  absent: boolean;
  note: string;
  prev_avg_pct: number | null;
  delta_pct: number | null;
  checked: boolean;
}

export interface ScoreSheetTierPacket {
  tier_id: 'foundation' | 'steady' | 'sprint';
  label: string;
  score_band: string;
  student_count: number;
  sample_names: string[];
  goal: string;
  question_plan: string;
  headless_prompt: string;
}

export interface ScoreSheetRemediationCard {
  student_id: string | null;
  student_name: string;
  score: number;
  score_pct: number;
  delta_pct: number | null;
  reason: string;
  note: string;
  card_prompt: string;
}

export interface ScoreSheetSummaryStats {
  recorded_count: number;
  absent_count: number;
  unmatched_count: number;
  missing_roster_count: number;
  max_score: number;
  avg_score: number | null;
  avg_pct: number | null;
  highest_score: number | null;
  lowest_score: number | null;
  pass_rate_pct: number | null;
  excellent_rate_pct: number | null;
  buckets: { label: string; count: number; pct: number }[];
  top_risers: { name: string; score_pct: number; delta_pct: number }[];
  top_slippers: { name: string; score_pct: number; delta_pct: number }[];
  focus_students: { name: string; score: number; score_pct: number }[];
  lecture_outline: string[];
  lecture_prompt: string;
  tiered_packets?: ScoreSheetTierPacket[];
  remediation_cards?: ScoreSheetRemediationCard[];
}

export interface ScoreSheetParseResponse {
  ok: true;
  title: string;
  subject: string;
  class_name: string;
  max_score: number;
  observed_on: string;
  entries: ScoreSheetParsedEntry[];
  missing_roster_students: { student_id: string; name: string }[];
  stats: ScoreSheetSummaryStats;
  ocr_text?: string;
  external_send: false;
}

export interface ScoreSheetCommitResponse {
  ok: true;
  saved_profiles: number;
  inserted_events: number;
  correction_enrolled_count?: number;
  skipped: number;
  stats: ScoreSheetSummaryStats;
  external_send: false;
}

export interface RecordingStickingPoint {
  topic: string;
  misconception: string;
  weak_count_in_graph: number;
  evidence_snippet: string;
}

export interface TonightHomeworkTier {
  tier_id: 'foundation' | 'consolidate' | 'extension';
  label: string;
  student_count: number;
  sample_students: string[];
  goal: string;
  question_plan: string;
}

export interface RecordingHomeworkSyncResponse {
  ok: true;
  applied: boolean;
  inserted_events: number;
  plan: {
    recording_id: string;
    lesson_title: string;
    subject: string;
    class_name: string;
    recorded_on: string;
    sticking_points: RecordingStickingPoint[];
    mentioned_students: { student_id: string; name: string }[];
    tiers: TonightHomeworkTier[];
    homework_prompt: string;
  };
  external_send: false;
}

export function parseScoreSheetApi(
  workspaceId: string,
  payload: {
    text?: string;
    imageBase64?: string;
    mimeType?: string;
    className?: string;
    title?: string;
    subject?: string;
    maxScore?: number;
  },
): Promise<ScoreSheetParseResponse> {
  return requestMobileEdge<ScoreSheetParseResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: 45_000,
    body: {
      action: 'score_sheet_parse',
      ...(payload.text ? { text: payload.text } : {}),
      ...(payload.imageBase64 ? { image_base64: payload.imageBase64 } : {}),
      ...(payload.mimeType ? { mime_type: payload.mimeType } : {}),
      ...(payload.className ? { class_name: payload.className } : {}),
      ...(payload.title ? { title: payload.title } : {}),
      ...(payload.subject ? { subject: payload.subject } : {}),
      ...(typeof payload.maxScore === 'number' ? { max_score: payload.maxScore } : {}),
    },
  });
}

export function commitScoreSheetApi(
  workspaceId: string,
  payload: {
    title: string;
    subject: string;
    className: string;
    maxScore: number;
    observedOn: string;
    entries: ScoreSheetParsedEntry[];
  },
): Promise<ScoreSheetCommitResponse> {
  return requestMobileEdge<ScoreSheetCommitResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: 35_000,
    body: {
      action: 'score_sheet_commit',
      title: payload.title,
      subject: payload.subject,
      class_name: payload.className,
      max_score: payload.maxScore,
      observed_on: payload.observedOn,
      entries: payload.entries,
    },
  });
}

export function syncRecordingGraphAndHomeworkApi(
  workspaceId: string,
  params: { recordingId: string; apply?: boolean },
): Promise<RecordingHomeworkSyncResponse> {
  return requestMobileEdge<RecordingHomeworkSyncResponse>({
    method: 'POST',
    workspaceId,
    timeoutMs: 30_000,
    body: {
      action: 'recording_sync_graph_and_homework',
      recording_id: params.recordingId,
      apply: params.apply === true,
    },
  });
}

// ---- M99 (#4 & #6): Correction Ledger + 7-Day Reforge + Exam Review Clusters ----

export interface CorrectionLedgerItem {
  item_key: string;
  student_id: string;
  student_name: string;
  class_name: string;
  subject: string;
  topic: string;
  score_rate: number | null;
  first_seen_date: string;
  days_pending: number;
  summary: string;
  due_for_reforge: boolean;
  retention_pct?: number;
  stability_days?: number;
  is_relapsed?: boolean;
  urgency_tier?: 'critical' | 'due' | 'fresh';
  urgency_score?: number;
}

export interface ReforgeTopicCandidate {
  topic: string;
  subject: string;
  student_count: number;
  sample_students: string[];
  max_days_pending: number;
  avg_retention_pct?: number;
  relapsed_count?: number;
  reason: string;
}

export interface ExamReviewCluster {
  cluster_id: string;
  title: string;
  focus_topics: string[];
  student_count: number;
  students: { student_id: string; name: string; avg_score_rate: number | null }[];
  study_goal: string;
  cluster_pack_prompt: string;
}

export interface PersonalMistakePacketSpec {
  student_id: string;
  name: string;
  class_name: string;
  avg_score_rate: number | null;
  weak_topics: string[];
  error_cues: string[];
  personal_sheet_prompt: string;
}

export interface CorrectionLedgerAndClustersResponse {
  ok: true;
  ledger: {
    class_name: string;
    generated_at: string;
    pending_count: number;
    resolved_recent_count: number;
    reforge_due_count: number;
    pending_items: CorrectionLedgerItem[];
    resolved_recent: { student_name: string; topic: string; resolved_on: string }[];
    reforge_candidates: ReforgeTopicCandidate[];
    reforge_quiz_prompt: string;
  };
  clusters: {
    class_name: string;
    generated_at: string;
    total_students: number;
    clusters: ExamReviewCluster[];
    personal_packets: PersonalMistakePacketSpec[];
  };
  external_send: false;
}

export function fetchCorrectionLedgerAndClusters(
  workspaceId: string,
  className?: string,
): Promise<CorrectionLedgerAndClustersResponse> {
  const query = className && className !== 'ALL'
    ? `mode=correction_ledger&class_name=${encodeURIComponent(className)}`
    : 'mode=correction_ledger';
  return requestMobileEdge<CorrectionLedgerAndClustersResponse>({
    method: 'GET',
    workspaceId,
    query,
  });
}

export function resolveCorrectionLedgerApi(
  workspaceId: string,
  payload: {
    className?: string;
    itemKeys?: string[];
    spokenText?: string;
    awardPoints?: boolean;
  },
): Promise<{
  ok: true;
  resolved_count: number;
  points_awarded: number;
  resolved_names: string[];
  external_send: false;
}> {
  return requestMobileEdge({
    method: 'POST',
    workspaceId,
    timeoutMs: 30_000,
    body: {
      action: 'correction_ledger_resolve',
      ...(payload.className ? { class_name: payload.className } : {}),
      ...(payload.itemKeys ? { item_keys: payload.itemKeys } : {}),
      ...(payload.spokenText ? { spoken_text: payload.spokenText } : {}),
      award_points: payload.awardPoints !== false,
    },
  });
}

// ---- M100 (#5 & #7): Notice Collection Checklists & Cross-Source Care Radar ----

export interface NoticeCollectionStudentItem {
  student_id: string;
  name: string;
  submitted: boolean;
  submitted_at: string | null;
}

export interface NoticeCollectionChecklist {
  collection_id: string;
  title: string;
  class_name: string;
  due_date: string | null;
  target_scope: string;
  required_items: string[];
  schedule_impact: string | null;
  source_excerpt: string;
  created_on: string;
  updated_at: string;
  linked_task_id: string | null;
  students: NoticeCollectionStudentItem[];
  submitted_count: number;
  pending_count: number;
  unsubmitted_reminder_draft: string;
}

export interface CareRadarEvidencePoint {
  date: string;
  category: string;
  category_label: string;
  summary: string;
}

export interface CareRadarStudentCard {
  student_id: string;
  name: string;
  class_name: string;
  care_level: 'priority' | 'watch';
  signal_categories: string[];
  signal_labels: string[];
  signal_count: number;
  summary_line: string;
  timeline: CareRadarEvidencePoint[];
  talk_outline: string[];
  parent_icebreaker_draft: string;
}

export interface CrossSourceCareRadarResponse {
  ok: true;
  radar: {
    class_name: string;
    generated_at: string;
    window_days: number;
    scanned_students: number;
    flagged_count: number;
    priority_count: number;
    cards: CareRadarStudentCard[];
    summary_line: string;
  };
  external_send: false;
}

export function fetchNoticeCollections(
  workspaceId: string,
): Promise<{ ok: true; collections: NoticeCollectionChecklist[]; external_send: false }> {
  return requestMobileEdge({
    method: 'GET',
    workspaceId,
    query: 'mode=notice_collections',
  });
}

export function createNoticeCollectionApi(
  workspaceId: string,
  payload: {
    text?: string;
    imageBase64?: string;
    mimeType?: string;
    className?: string;
    createTask?: boolean;
  },
): Promise<{ ok: true; checklist: NoticeCollectionChecklist; ocr_text?: string; external_send: false }> {
  return requestMobileEdge({
    method: 'POST',
    workspaceId,
    timeoutMs: 45_000,
    body: {
      action: 'notice_collection_create',
      ...(payload.text ? { text: payload.text } : {}),
      ...(payload.imageBase64 ? { image_base64: payload.imageBase64 } : {}),
      ...(payload.mimeType ? { mime_type: payload.mimeType } : {}),
      ...(payload.className ? { class_name: payload.className } : {}),
      create_task: payload.createTask !== false,
    },
  });
}

export function mutateNoticeCollectionApi(
  workspaceId: string,
  payload: {
    collectionId: string;
    op?: 'toggle' | 'batch_spoken' | 'delete';
    studentIds?: string[];
    spokenText?: string;
    markSubmitted?: boolean;
  },
): Promise<{ ok: true; checklist?: NoticeCollectionChecklist; changed_names?: string[]; external_send: false }> {
  return requestMobileEdge({
    method: 'POST',
    workspaceId,
    body: {
      action: 'notice_collection_toggle',
      collection_id: payload.collectionId,
      op: payload.op || 'toggle',
      ...(payload.studentIds ? { student_ids: payload.studentIds } : {}),
      ...(payload.spokenText ? { spoken_text: payload.spokenText } : {}),
      ...(typeof payload.markSubmitted === 'boolean' ? { mark_submitted: payload.markSubmitted } : {}),
    },
  });
}

export function fetchCrossSourceCareRadar(
  workspaceId: string,
  className?: string,
): Promise<CrossSourceCareRadarResponse> {
  const query = className && className !== 'ALL'
    ? `mode=cross_source_care_radar&class_name=${encodeURIComponent(className)}`
    : 'mode=cross_source_care_radar';
  return requestMobileEdge<CrossSourceCareRadarResponse>({
    method: 'GET',
    workspaceId,
    query,
  });
}

// ---- M101 (#9): This-Week Temporary Schedule Overrides (Auto-Reset Next Monday) ----

export type TempScheduleOverrideKind = 'swap' | 'substitute' | 'cancel' | 'exam';

export interface TempScheduleOverrideItem {
  override_id: string;
  week_start: string;
  kind: TempScheduleOverrideKind;
  day_of_week: number;
  period: number;
  target_day_of_week?: number | null;
  target_period?: number | null;
  subject?: string | null;
  class_name?: string | null;
  note?: string | null;
  created_at: string;
  description?: string;
}

export interface EffectiveTimetableSlot {
  input_id: string;
  day_of_week: number;
  period: number;
  subject: string;
  class_name: string;
  notes?: string | null;
  override_badge?: string | null;
  override_kind?: TempScheduleOverrideKind | null;
  override_id?: string | null;
  is_cancelled?: boolean;
}

export interface TempScheduleOverridesResponse {
  ok: true;
  week_start: string;
  next_reset_date: string;
  active_overrides: TempScheduleOverrideItem[];
  effective_slots: EffectiveTimetableSlot[];
  base_slot_count: number;
  summary_line: string;
  external_send: false;
}

export interface MutateTempScheduleOverrideResponse {
  ok: true;
  op: string;
  week_start: string;
  next_reset_date: string;
  added_description?: string;
  active_overrides: TempScheduleOverrideItem[];
  summary_line: string;
  external_send: false;
}

export function fetchTempScheduleOverrides(
  workspaceId: string,
): Promise<TempScheduleOverridesResponse> {
  return requestMobileEdge<TempScheduleOverridesResponse>({
    method: 'GET',
    workspaceId,
    query: 'mode=temp_schedule_overrides',
  });
}

export function mutateTempScheduleOverrideApi(
  workspaceId: string,
  payload: {
    op: 'parse_and_add' | 'add' | 'remove' | 'clear_week';
    text?: string;
    overrideId?: string;
    kind?: TempScheduleOverrideKind;
    dayOfWeek?: number;
    period?: number;
    targetDayOfWeek?: number;
    targetPeriod?: number;
    subject?: string;
    className?: string;
    note?: string;
  },
): Promise<MutateTempScheduleOverrideResponse> {
  return requestMobileEdge<MutateTempScheduleOverrideResponse>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'temp_schedule_override_mutate',
      op: payload.op,
      ...(payload.text ? { text: payload.text } : {}),
      ...(payload.overrideId ? { override_id: payload.overrideId } : {}),
      ...(payload.kind ? { kind: payload.kind } : {}),
      ...(payload.dayOfWeek != null ? { day_of_week: payload.dayOfWeek } : {}),
      ...(payload.period != null ? { period: payload.period } : {}),
      ...(payload.targetDayOfWeek != null ? { target_day_of_week: payload.targetDayOfWeek } : {}),
      ...(payload.targetPeriod != null ? { target_period: payload.targetPeriod } : {}),
      ...(payload.subject ? { subject: payload.subject } : {}),
      ...(payload.className ? { class_name: payload.className } : {}),
      ...(payload.note ? { note: payload.note } : {}),
    },
  });
}


// M124 (P1): EduPi Native Homeroom Ledger & Optional External Helper Sync Bridge

export interface NativeHomeroomSummaryResponse {
  ok: true;
  today_iso: string;
  attendance_submitted: boolean;
  today_attendance: {
    date_iso: string;
    class_name: string;
    submitted_at: string;
    absent_names: string[];
    late_names: string[];
    note?: string;
  } | null;
  open_risks_count: number;
  open_risks: {
    risk_id: string;
    student_name: string;
    class_name: string;
    title: string;
    note?: string;
    status: 'open' | 'resolved';
    created_at: string;
  }[];
  updated_at: string;
  external_send: false;
}

export function fetchNativeHomeroomLedgerApi(
  workspaceId: string,
): Promise<NativeHomeroomSummaryResponse> {
  return requestMobileEdge<NativeHomeroomSummaryResponse>({
    method: 'GET',
    workspaceId,
    query: 'mode=homeroom_native_summary',
  });
}

export function recordNativeHomeroomEntryApi(
  workspaceId: string,
  payload: {
    op: 'submit_attendance' | 'create_risk' | 'resolve_risk';
    dateIso?: string;
    className?: string;
    absentNames?: string[];
    lateNames?: string[];
    studentName?: string;
    title?: string;
    note?: string;
    riskId?: string;
  },
): Promise<{ ok: true; external_send: false }> {
  return requestMobileEdge<{ ok: true; external_send: false }>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'homeroom_native_record',
      op: payload.op,
      ...(payload.dateIso ? { date_iso: payload.dateIso } : {}),
      ...(payload.className ? { class_name: payload.className } : {}),
      ...(payload.absentNames ? { absent_names: payload.absentNames } : {}),
      ...(payload.lateNames ? { late_names: payload.lateNames } : {}),
      ...(payload.studentName ? { student_name: payload.studentName } : {}),
      ...(payload.title ? { title: payload.title } : {}),
      ...(payload.note ? { note: payload.note } : {}),
      ...(payload.riskId ? { risk_id: payload.riskId } : {}),
    },
  });
}

export function syncWslhToEduPiApi(
  workspaceId: string,
  payload: {
    className?: string;
    dateIso?: string;
    absences?: { student_name: string; status: string; note?: string; id?: string }[];
    risks?: { id?: string; student_name: string; title: string; level?: string; status?: string }[];
    behaviors?: { id?: string; student_name: string; delta?: number; reason: string; date?: string }[];
  },
): Promise<{ ok: true; syncedEvents: number; syncedAt: string; external_send: false }> {
  return requestMobileEdge<{ ok: true; syncedEvents: number; syncedAt: string; external_send: false }>({
    method: 'POST',
    workspaceId,
    body: {
      action: 'wslh_sync_to_edupi',
      ...(payload.className ? { class_name: payload.className } : {}),
      ...(payload.dateIso ? { date_iso: payload.dateIso } : {}),
      absences: payload.absences ?? [],
      risks: payload.risks ?? [],
      behaviors: payload.behaviors ?? [],
    },
  });
}
