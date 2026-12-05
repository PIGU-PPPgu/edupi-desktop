import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';

export type HomeroomQuickTileId =
  | 'checkin'
  | 'points'
  | 'praise'
  | 'duty'
  | 'homework'
  | 'mentor_pair'
  | 'comments'
  | 'parent_meeting'
  | 'seating'
  | 'observation'
  | 'notice'
  | 'pe_attendance';

export type ClassesQuickTileId = 'seating' | 'graph' | 'grades' | 'observation';

export type SandboxModuleKey = 'mentor_pair' | 'parent_meeting' | 'homework_action';

export type MentorRubricActor = 'mentor' | 'apprentice' | 'both';

export interface MentorRubricItem {
  id: string;
  label: string;
  actor: MentorRubricActor;
  delta: number;
  needNote?: boolean;
}

export interface SeatingDefaultPrefs {
  layoutMode: 'group' | 'desk';
  colsPerRow: number;
  groupSize: 1 | 2 | 4 | 5 | 6 | 8;
  podiumPos: 'top' | 'bottom';
}

export interface WorkspaceUiConfig {
  version: 1;
  homeroom_quick_tiles: HomeroomQuickTileId[];
  homeroom_quick_limit: number;
  classes_quick_tiles: ClassesQuickTileId[];
  enabled_modules: Record<SandboxModuleKey, boolean>;
  hidden_sections: string[];
  mentor_rubric: MentorRubricItem[];
  seating_defaults: SeatingDefaultPrefs;
}

export interface WorkspaceUiConfigResponse {
  ok: true;
  workspace_id: string;
  revision: number;
  updated_at: string | null;
  config: WorkspaceUiConfig;
  external_send: false;
}

export const OWNER_WORKSPACE_ID = '03993cf6-eb11-4039-a161-09060a5a2d85';

export const HOMEROOM_TILE_META: {
  id: HomeroomQuickTileId;
  label: string;
  subtitle: string;
  requiresModule?: SandboxModuleKey;
}[] = [
  { id: 'checkin', label: '考勤点名', subtitle: '今日出勤与请假' },
  { id: 'points', label: '积分加减', subtitle: '个人或全组记分' },
  { id: 'praise', label: '成长表扬', subtitle: '记录闪光瞬间' },
  { id: 'duty', label: '值日检查', subtitle: '轮值打卡与调班' },
  { id: 'homework', label: '作业联动', subtitle: '智学异常跟进', requiresModule: 'homework_action' },
  { id: 'mentor_pair', label: '师徒提问', subtitle: '小组帮扶与查作业', requiresModule: 'mentor_pair' },
  { id: 'comments', label: '评语档案', subtitle: 'AI 写评语与成长报告' },
  { id: 'parent_meeting', label: '家长会', subtitle: '脱敏提词与汇总', requiresModule: 'parent_meeting' },
  { id: 'seating', label: '座位编排', subtitle: '进入班级座位表' },
  { id: 'observation', label: '记观察', subtitle: '快速记录学生事件' },
  { id: 'notice', label: '通知模板', subtitle: '常用家校通知' },
  { id: 'pe_attendance', label: '体育考勤', subtitle: '见习与出勤登记' },
];

export const DEFAULT_MENTOR_RUBRIC: MentorRubricItem[] = [
  { id: 'help', label: '师傅帮扶', actor: 'mentor', delta: 1, needNote: false },
  { id: 'ask', label: '徒弟提问', actor: 'apprentice', delta: 1, needNote: true },
  { id: 'check_hw', label: '师傅查作业', actor: 'mentor', delta: 1, needNote: false },
];

export function buildDefaultWorkspaceUiConfig(workspaceId?: string | null): WorkspaceUiConfig {
  const isOwner = workspaceId === OWNER_WORKSPACE_ID;
  return {
    version: 1,
    homeroom_quick_tiles: isOwner
      ? ['checkin', 'points', 'praise', 'duty', 'homework', 'mentor_pair']
      : ['checkin', 'points', 'praise', 'duty', 'homework', 'comments'],
    homeroom_quick_limit: 6,
    classes_quick_tiles: ['seating', 'graph', 'grades', 'observation'],
    enabled_modules: {
      mentor_pair: isOwner,
      parent_meeting: true,
      homework_action: true,
    },
    hidden_sections: [],
    mentor_rubric: DEFAULT_MENTOR_RUBRIC.map((x) => ({ ...x })),
    seating_defaults: {
      layoutMode: 'group',
      colsPerRow: 4,
      groupSize: 4,
      podiumPos: 'bottom',
    },
  };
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

async function requestUiConfig<T>(params: {
  method: 'GET' | 'POST';
  workspaceId: string;
  query?: string;
  body?: Record<string, unknown>;
}): Promise<T> {
  const url = `${SUPABASE_URL}/functions/v1/edupi-mobile-chat${params.query ? `?${params.query}` : ''}`;
  const runOnce = async (token: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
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

export function fetchWorkspaceUiConfig(workspaceId: string): Promise<WorkspaceUiConfigResponse> {
  return requestUiConfig({
    method: 'GET',
    workspaceId,
    query: 'mode=workspace_ui_config',
  });
}

export type WorkspaceUiConfigPatch = Partial<
  Omit<WorkspaceUiConfig, 'version' | 'enabled_modules' | 'seating_defaults'>
> & {
  enabled_modules?: Partial<Record<SandboxModuleKey, boolean>>;
  seating_defaults?: Partial<SeatingDefaultPrefs>;
};

export function updateWorkspaceUiConfig(
  workspaceId: string,
  patch: WorkspaceUiConfigPatch,
  opts?: { reset?: boolean },
): Promise<WorkspaceUiConfigResponse> {
  return requestUiConfig({
    method: 'POST',
    workspaceId,
    body: {
      action: 'workspace_ui_config_update',
      patch,
      reset: opts?.reset === true,
    },
  });
}
