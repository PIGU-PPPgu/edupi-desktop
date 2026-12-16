/**
 * M84-A: Multi-Source Connection Health & Self-Healing Re-Auth Engine (Deterministic, Zero-LLM).
 *
 * Evaluates workspace connector health (Zhixue, Jyeoo, 21cnjy) and local perception feeder
 * heartbeats (Desktop folders, DingTalk, Feishu, local Zhixue sync) WITHOUT ever decrypting
 * or exposing credential values.
 *
 * Key design invariants:
 * - Zero secrets read/returned (only checks key presence & non-secret metadata/timestamps).
 * - If mobile QR re-auth refreshes cloud `zhixue.last_tested_at` newer than local
 *   `zhixue_local_at`, status flips to `ok` immediately and open `zx_auth_expired:*` signals auto-close.
 * - Weekly dedupe ref `zx_auth_expired:YYYY-Www` integrates with M81 handled-signal guards so
 *   dismissing once silences the reminder for that ISO week.
 * - external_send is ALWAYS false.
 */

// deno-lint-ignore no-explicit-any
type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type SourceHealthStatus =
  | "ok"
  | "stale"
  | "needs_reauth"
  | "partial"
  | "unconfigured";

export type SourceHealthId =
  | "zhixue"
  | "jyeoo"
  | "21cnjy"
  | "desktop_feeder"
  | "dingtalk"
  | "feishu";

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
  action_route: "/zhixue" | "/settings" | null;
}

export interface SourceHealthSummary {
  ok: true;
  overall_status: "healthy" | "attention";
  issues_count: number;
  zhixue_needs_reauth: boolean;
  zhixue_expired_hours: number | null;
  feeder_stale: boolean;
  weekly_dedupe_ref: string;
  items: SourceHealthItem[];
  checked_at: string;
  external_send: false;
}

export interface ConnectorHealthRowInput {
  connector_id: string;
  enabled?: boolean | null;
  last_status?: string | null;
  last_error?: string | null;
  last_tested_at?: string | null;
  updated_at?: string | null;
  meta_json?: Record<string, unknown> | null;
  has_credentials?: boolean;
}

export interface DeskSettingsHealthInput {
  last_desktop_sync_at?: string | null;
  last_dingtalk_sync_at?: string | null;
}

function shanghaiNowIso(nowIso?: string): string {
  if (nowIso && Number.isFinite(Date.parse(nowIso))) {
    return new Date(Date.parse(nowIso)).toISOString();
  }
  return new Date().toISOString();
}

function shanghaiDatePart(nowIso: string): string {
  const ms = Date.parse(nowIso);
  const bj = new Date((Number.isFinite(ms) ? ms : Date.now()) + 8 * 3600_000);
  return bj.toISOString().slice(0, 10);
}

/**
 * Deterministic ISO-8601 week key `YYYY-Www` based on Shanghai calendar date.
 */
export function isoWeekKeyFromDate(nowIso: string): string {
  const datePart = /^\d{4}-\d{2}-\d{2}$/u.test(nowIso)
    ? nowIso
    : shanghaiDatePart(nowIso);
  const dt = new Date(`${datePart}T00:00:00Z`);
  const dayNum = dt.getUTCDay() || 7; // Mon=1..Sun=7
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function hoursSince(iso: string | null | undefined, nowMs: number): number | null {
  if (!iso || typeof iso !== "string") return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round(((nowMs - t) / 3_600_000) * 10) / 10);
}

function formatAgoZh(hours: number | null): string {
  if (hours === null) return "尚无记录";
  if (hours < 1) return "刚刚同步";
  if (hours < 24) return `${Math.round(hours)} 小时前同步`;
  const days = Math.floor(hours / 24);
  return `${days} 天前同步`;
}

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

const REAUTH_ERROR_RE = /(?:过期|重新扫码|重新登录|needs_login|expired|401|认证失败|登录失效)/iu;

export function buildSourceHealthSummary(input: {
  nowIso?: string;
  connectors: ConnectorHealthRowInput[];
  deskSettings?: DeskSettingsHealthInput | null;
}): SourceHealthSummary {
  const checkedAt = shanghaiNowIso(input.nowIso);
  const nowMs = Date.parse(checkedAt);
  const weekKey = isoWeekKeyFromDate(checkedAt);
  const weeklyDedupeRef = `zx_auth_expired:${weekKey}`;

  const byId = new Map<string, ConnectorHealthRowInput>();
  for (const row of Array.isArray(input.connectors) ? input.connectors : []) {
    if (row && typeof row.connector_id === "string") {
      byId.set(row.connector_id, row);
    }
  }

  const feederRow = byId.get("local_perception_feeder");
  const feederMeta = asObj(feederRow?.meta_json);
  const feederHeartbeatIso =
    (typeof feederMeta.heartbeat_at === "string" && feederMeta.heartbeat_at) ||
    feederRow?.last_tested_at ||
    input.deskSettings?.last_desktop_sync_at ||
    null;
  const feederStaleHours = hoursSince(feederHeartbeatIso, nowMs);

  // 1. Zhixuewang
  const zxRow = byId.get("zhixue");
  const zxCloudTested = zxRow?.last_tested_at || zxRow?.updated_at || null;
  const zxCloudMs = zxCloudTested && Number.isFinite(Date.parse(zxCloudTested))
    ? Date.parse(zxCloudTested)
    : 0;
  const zxLocalStatus =
    typeof feederMeta.zhixue_local_status === "string" ? feederMeta.zhixue_local_status : "";
  const zxLocalAt =
    typeof feederMeta.zhixue_local_at === "string" ? feederMeta.zhixue_local_at : null;
  const zxLocalMs = zxLocalAt && Number.isFinite(Date.parse(zxLocalAt)) ? Date.parse(zxLocalAt) : 0;

  // Local needs_login only overrides cloud if local check is newer than cloud QR login!
  const localReportsExpired =
    zxLocalStatus === "needs_login" && (zxCloudMs === 0 || zxLocalMs >= zxCloudMs - 60_000);
  const cloudReportsExpired =
    zxRow?.last_status === "needs_login" ||
    REAUTH_ERROR_RE.test(String(zxRow?.last_error || ""));

  const zxHours = hoursSince(zxCloudTested, nowMs);
  let zxItem: SourceHealthItem;
  let zhixueNeedsReauth = false;
  let zhixueExpiredHours: number | null = null;

  if (!zxRow && !zxLocalStatus) {
    zxItem = {
      id: "zhixue",
      label: "智学网学情",
      status: "unconfigured",
      status_label: "未连接",
      detail: "连接后可自动同步作业与学情月报",
      last_sync_at: null,
      stale_hours: null,
      needs_action: false,
      action_label: "去扫码连接",
      action_route: "/zhixue",
    };
  } else if (cloudReportsExpired || localReportsExpired) {
    zhixueNeedsReauth = true;
    zhixueExpiredHours = zxHours ?? hoursSince(zxLocalAt, nowMs);
    const reasonText = localReportsExpired && !cloudReportsExpired
      ? `本机智学网登录态已过期（云端上次同步：${formatAgoZh(zxHours)}），扫码一次即可续期`
      : `智学网登录态已失效（${formatAgoZh(zxHours)}），请扫码续期`;
    zxItem = {
      id: "zhixue",
      label: "智学网学情",
      status: "needs_reauth",
      status_label: "登录已过期",
      detail: reasonText,
      last_sync_at: zxCloudTested,
      stale_hours: zxHours,
      needs_action: true,
      action_label: "去扫码续期",
      action_route: "/zhixue",
    };
  } else if (zxRow?.enabled === false) {
    zxItem = {
      id: "zhixue",
      label: "智学网学情",
      status: "unconfigured",
      status_label: "已停用",
      detail: "当前已关闭智学网同步",
      last_sync_at: zxCloudTested,
      stale_hours: zxHours,
      needs_action: false,
      action_label: "重新连接",
      action_route: "/zhixue",
    };
  } else if (zxHours !== null && zxHours > 24 * 7) {
    zxItem = {
      id: "zhixue",
      label: "智学网学情",
      status: "stale",
      status_label: "超过 7 天未同步",
      detail: `${formatAgoZh(zxHours)}，如登录已失效可一键扫码续期`,
      last_sync_at: zxCloudTested,
      stale_hours: zxHours,
      needs_action: true,
      action_label: "检查并同步",
      action_route: "/zhixue",
    };
  } else {
    const zxMeta = asObj(zxRow?.meta_json);
    const summary = typeof zxMeta.last_sync_summary === "string" && zxMeta.last_sync_summary
      ? zxMeta.last_sync_summary
      : formatAgoZh(zxHours);
    zxItem = {
      id: "zhixue",
      label: "智学网学情",
      status: "ok",
      status_label: "正常",
      detail: summary,
      last_sync_at: zxCloudTested,
      stale_hours: zxHours,
      needs_action: false,
      action_label: null,
      action_route: "/zhixue",
    };
  }

  // 2 & 3. Question banks (Jyeoo & 21cnjy)
  const buildQbItem = (id: "jyeoo" | "21cnjy", label: string): SourceHealthItem => {
    const row = byId.get(id);
    if (!row || row.enabled === false || row.has_credentials === false) {
      return {
        id,
        label,
        status: "unconfigured",
        status_label: "未连接",
        detail: "免登录全网公开搜题已就绪，如需自有题库账号可再绑定",
        last_sync_at: null,
        stale_hours: null,
        needs_action: false,
        action_label: "去搜题台",
        action_route: "/question-bank",
      };
    }
    const lastAt = row.last_tested_at || row.updated_at || null;
    const hrs = hoursSince(lastAt, nowMs);
    const err = String(row.last_error || "").trim();
    if (row.last_status === "error" || REAUTH_ERROR_RE.test(err)) {
      return {
        id,
        label,
        status: "needs_reauth",
        status_label: "需重新授权",
        detail: err ? err.slice(0, 80) : "上次调用失败，请在设置中重新授权",
        last_sync_at: lastAt,
        stale_hours: hrs,
        needs_action: true,
        action_label: "重新授权",
        action_route: "/settings",
      };
    }
    return {
      id,
      label,
      status: "ok",
      status_label: "正常",
      detail: `已加密连接 · ${formatAgoZh(hrs)}`,
      last_sync_at: lastAt,
      stale_hours: hrs,
      needs_action: false,
      action_label: null,
      action_route: "/settings",
    };
  };

  const jyeooItem = buildQbItem("jyeoo", "菁优网题库");
  const cnjyItem = buildQbItem("21cnjy", "21世纪教育题库");

  // 4. Local Desktop Perception Feeder
  let feederStale = false;
  let desktopItem: SourceHealthItem;
  if (!feederHeartbeatIso) {
    desktopItem = {
      id: "desktop_feeder",
      label: "电脑文件与本地感知",
      status: "unconfigured",
      status_label: "未启用",
      detail: "尚未收到 Mac 本地定时感知上报",
      last_sync_at: null,
      stale_hours: null,
      needs_action: false,
      action_label: null,
      action_route: null,
    };
  } else if (feederStaleHours !== null && feederStaleHours >= 24) {
    feederStale = true;
    desktopItem = {
      id: "desktop_feeder",
      label: "电脑文件与本地感知",
      status: "stale",
      status_label: "超过 24 小时未上报",
      detail: `${formatAgoZh(feederStaleHours)}，请确认 Mac 已开机且定时同步正常`,
      last_sync_at: feederHeartbeatIso,
      stale_hours: feederStaleHours,
      needs_action: true,
      action_label: null,
      action_route: null,
    };
  } else {
    const localZxNote =
      feederMeta.zhixue_local_status === "needs_login" && feederMeta.zhixue_ok === true
        ? " · 云端智学快照可用"
        : "";
    desktopItem = {
      id: "desktop_feeder",
      label: "电脑文件与本地感知",
      status: "ok",
      status_label: "正常",
      detail: `${formatAgoZh(feederStaleHours)}${localZxNote}`,
      last_sync_at: feederHeartbeatIso,
      stale_hours: feederStaleHours,
      needs_action: false,
      action_label: null,
      action_route: null,
    };
  }

  // 5. DingTalk
  const dtSyncIso =
    (feederMeta.dingtalk_ok === true ? feederHeartbeatIso : null) ||
    input.deskSettings?.last_dingtalk_sync_at ||
    null;
  const dtHours = hoursSince(dtSyncIso, nowMs);
  let dingtalkItem: SourceHealthItem;
  if (!dtSyncIso && feederMeta.dingtalk_ok !== false) {
    dingtalkItem = {
      id: "dingtalk",
      label: "钉钉消息与待办",
      status: "unconfigured",
      status_label: "未接入",
      detail: "尚未同步钉钉通知或待办",
      last_sync_at: null,
      stale_hours: null,
      needs_action: false,
      action_label: null,
      action_route: null,
    };
  } else if (feederMeta.dingtalk_ok === false || (dtHours !== null && dtHours >= 24)) {
    dingtalkItem = {
      id: "dingtalk",
      label: "钉钉消息与待办",
      status: "stale",
      status_label: "同步暂停",
      detail: dtHours !== null ? `${formatAgoZh(dtHours)}，请检查电脑端钉钉登录态` : "本机钉钉同步失败",
      last_sync_at: dtSyncIso,
      stale_hours: dtHours,
      needs_action: true,
      action_label: null,
      action_route: null,
    };
  } else {
    dingtalkItem = {
      id: "dingtalk",
      label: "钉钉消息与待办",
      status: "ok",
      status_label: "正常",
      detail: formatAgoZh(dtHours),
      last_sync_at: dtSyncIso,
      stale_hours: dtHours,
      needs_action: false,
      action_label: null,
      action_route: null,
    };
  }

  // 6. Feishu
  const fsBotReady = feederMeta.feishu_bot_ready === true;
  const fsUserReady = feederMeta.feishu_user_ready === true;
  let feishuItem: SourceHealthItem;
  if (fsBotReady && fsUserReady) {
    feishuItem = {
      id: "feishu",
      label: "飞书消息与日程",
      status: "ok",
      status_label: "正常",
      detail: formatAgoZh(feederStaleHours),
      last_sync_at: feederHeartbeatIso,
      stale_hours: feederStaleHours,
      needs_action: false,
      action_label: null,
      action_route: null,
    };
  } else if (fsBotReady && !fsUserReady) {
    feishuItem = {
      id: "feishu",
      label: "飞书消息与日程",
      status: "partial",
      status_label: "仅机器人就绪",
      detail: "用户态未授权，飞书群消息与日程暂不拉取",
      last_sync_at: feederHeartbeatIso,
      stale_hours: feederStaleHours,
      needs_action: false,
      action_label: null,
      action_route: null,
    };
  } else {
    feishuItem = {
      id: "feishu",
      label: "飞书消息与日程",
      status: "unconfigured",
      status_label: "未接入",
      detail: "可在电脑端配置飞书感知后启用",
      last_sync_at: null,
      stale_hours: null,
      needs_action: false,
      action_label: null,
      action_route: null,
    };
  }

  const items: SourceHealthItem[] = [
    zxItem,
    jyeooItem,
    cnjyItem,
    desktopItem,
    dingtalkItem,
    feishuItem,
  ];
  const issuesCount = items.filter((it) => it.needs_action).length;

  return {
    ok: true,
    overall_status: issuesCount > 0 ? "attention" : "healthy",
    issues_count: issuesCount,
    zhixue_needs_reauth: zhixueNeedsReauth,
    zhixue_expired_hours: zhixueExpiredHours,
    feeder_stale: feederStale,
    weekly_dedupe_ref: weeklyDedupeRef,
    items,
    checked_at: checkedAt,
    external_send: false,
  };
}

export async function fetchWorkspaceSourceHealthCloud(
  adminDb: AdminDb,
  workspaceId: string,
  nowIso?: string,
): Promise<SourceHealthSummary> {
  const [connRes, settingsRes] = await Promise.all([
    adminDb
      .from("workspace_connectors")
      .select("connector_id,enabled,last_status,last_error,last_tested_at,updated_at,meta_json,credentials_json")
      .eq("workspace_id", workspaceId)
      .in("connector_id", ["zhixue", "jyeoo", "21cnjy", "local_perception_feeder"]),
    adminDb
      .from("l5_desk_settings")
      .select("last_desktop_sync_at,last_dingtalk_sync_at")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
  ]);

  const rawConns = Array.isArray(connRes?.data)
    ? (connRes.data as Array<Record<string, unknown>>)
    : [];
  const connectors: ConnectorHealthRowInput[] = rawConns.map((r) => {
    const creds = asObj(r.credentials_json);
    const hasCredentials = Object.values(creds).some(
      (v) => typeof v === "string" && v.trim().length > 0,
    );
    return {
      connector_id: String(r.connector_id || ""),
      enabled: typeof r.enabled === "boolean" ? r.enabled : null,
      last_status: typeof r.last_status === "string" ? r.last_status : null,
      last_error: typeof r.last_error === "string" ? r.last_error : null,
      last_tested_at: typeof r.last_tested_at === "string" ? r.last_tested_at : null,
      updated_at: typeof r.updated_at === "string" ? r.updated_at : null,
      meta_json: asObj(r.meta_json),
      has_credentials: hasCredentials,
    };
  });

  const deskSettings = settingsRes?.data
    ? {
        last_desktop_sync_at:
          typeof settingsRes.data.last_desktop_sync_at === "string"
            ? settingsRes.data.last_desktop_sync_at
            : null,
        last_dingtalk_sync_at:
          typeof settingsRes.data.last_dingtalk_sync_at === "string"
            ? settingsRes.data.last_dingtalk_sync_at
            : null,
      }
    : null;

  return buildSourceHealthSummary({
    nowIso,
    connectors,
    deskSettings,
  });
}

/**
 * Automatically closes open weekly `zx_auth_expired:*` signals once Zhixue QR login succeeds.
 */
export async function autoClearZhixueReauthSignalsCloud(
  adminDb: AdminDb,
  workspaceId: string,
  nowIso?: string,
): Promise<number> {
  const ts = shanghaiNowIso(nowIso);
  const { data } = await adminDb
    .from("l5_signal_inbox")
    .update({ status: "done", updated_at: ts })
    .eq("workspace_id", workspaceId)
    .eq("source_kind", "zhixue")
    .like("source_ref", "zx_auth_expired:%")
    .in("status", ["pending", "producing", "ready"])
    .select("signal_id");
  return Array.isArray(data) ? data.length : 0;
}
