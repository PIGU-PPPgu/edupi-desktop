import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { EduPiApiError } from './contracts';
import { getSupabaseClient } from './supabase';

export type SourceHealthStatus =
  | 'ok'
  | 'stale'
  | 'needs_reauth'
  | 'partial'
  | 'unconfigured';

export type SourceHealthId =
  | 'zhixue'
  | 'jyeoo'
  | '21cnjy'
  | 'desktop_feeder'
  | 'dingtalk'
  | 'feishu';

export interface SourceHealthItem {
  id: SourceHealthId;
  label: string;
  status: SourceHealthStatus;
  status_label: string;
  detail: string;
  last_sync_at: string | null;
  stale_hours: number | null;
  needs_action: boolean;
  action_label: string | null;
  action_route: '/zhixue' | '/settings' | null;
}

export interface SourceHealthSummary {
  ok: true;
  overall_status: 'healthy' | 'attention';
  issues_count: number;
  zhixue_needs_reauth: boolean;
  zhixue_expired_hours: number | null;
  feeder_stale: boolean;
  weekly_dedupe_ref: string;
  items: SourceHealthItem[];
  checked_at: string;
  external_send: false;
}

async function getAccessToken(forceRefresh = false): Promise<string> {
  const client = getSupabaseClient();
  if (forceRefresh) {
    const refreshed = await client.auth.refreshSession();
    if (refreshed.data.session?.access_token) {
      return refreshed.data.session.access_token;
    }
  }
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new EduPiApiError('auth_required', '请先登录 EduPi。', 401);
  return token;
}

export async function fetchConnectorHealthApi(
  workspaceId: string,
): Promise<SourceHealthSummary> {
  const url = `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/edupi-mobile-chat?mode=connector_health`;

  const runOnce = async (token: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const resp = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'x-edupi-workspace-id': workspaceId,
        },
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
      String(parsed.code || 'connector_health_failed'),
      String(parsed.message || parsed.error || `请求失败（HTTP ${resp.status}）`),
      resp.status,
    );
  }
  return parsed as unknown as SourceHealthSummary;
}
