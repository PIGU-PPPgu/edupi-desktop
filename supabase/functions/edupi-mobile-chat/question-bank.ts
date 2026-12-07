// Cloud Question Bank MCP Connectors (菁优网 yoyoai & 21世纪教育 21cnjy)
// Implements OAuth 2.1 + PKCE S256 + RFC 7591 Dynamic Client Registration + Streamable-HTTP MCP
// Credentials are persisted per workspace in `edupi.workspace_connectors` (`connector_id = "jyeoo" | "21cnjy"`).

import { decryptCredentialRecord, encryptCredentialRecord } from "./crypto-quota.ts";

// deno-lint-ignore no-explicit-any
type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type QuestionBankProviderId = "jyeoo" | "21cnjy";

export const MOBILE_OAUTH_REDIRECT_URI = "http://127.0.0.1:38421/oauth/callback";
export const DEVICE_MCP_OPERATION = "question_bank_mcp_call";
const MCP_PROTOCOL_VERSION = "2025-03-26";

export interface QuestionBankProviderConfig {
  id: QuestionBankProviderId;
  name: string;
  shortName: string;
  tagline: string;
  note: string;
  mcpUrl: string;
  defaultAuthServer: string;
  defaultScopes?: string;
  supportsApiKey: boolean;
  apiKeyHeader?: string;
}

export const QUESTION_BANK_PROVIDERS: Record<QuestionBankProviderId, QuestionBankProviderConfig> = {
  jyeoo: {
    id: "jyeoo",
    name: "菁优网（yoyoai）",
    shortName: "菁优网",
    tagline: "全国各学科真题试卷检索、智能组卷与双向细目表",
    note: "支持微信扫码、手机号验证码或账号密码登录授权。",
    mcpUrl: "https://api.jyeoo.com/mcp",
    defaultAuthServer: "https://api.jyeoo.com",
    defaultScopes: "mcp:tools offline_access",
    supportsApiKey: false,
  },
  "21cnjy": {
    id: "21cnjy",
    name: "21世纪教育",
    shortName: "21世纪教育",
    tagline: "K12 课件、教案、试卷与教学素材检索及下载",
    note: "搜索与预览普通账号即用；下载资源包需校网通账号，也支持粘贴 MCP 密钥直连。",
    mcpUrl: "https://mcp.21cnjy.com/mcp",
    defaultAuthServer: "https://www.21cnjy.com",
    supportsApiKey: true,
    apiKeyHeader: "X-Api-Key",
  },
};

export const QUESTION_BANK_PROVIDER_IDS: QuestionBankProviderId[] = ["jyeoo", "21cnjy"];

export function isQuestionBankProvider(value: unknown): value is QuestionBankProviderId {
  return value === "jyeoo" || value === "21cnjy";
}

export interface QuestionBankToolSummary {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

interface StoredCredentials {
  authMode?: "oauth" | "api_key";
  clientId?: string;
  redirectUri?: string;
  tokenEndpoint?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string | null;
  scope?: string | null;
  apiKey?: string;
  connectedAt?: string;
}

interface PendingOAuthMeta {
  state: string;
  code_verifier: string;
  client_id: string;
  redirect_uri: string;
  token_endpoint: string;
  created_at: string;
}

interface StoredMeta {
  pending_oauth?: PendingOAuthMeta | null;
  tools?: QuestionBankToolSummary[];
  summary?: string;
  [key: string]: unknown;
}

export interface PublicQuestionBankStatus {
  id: QuestionBankProviderId;
  name: string;
  short_name: string;
  tagline: string;
  note: string;
  supports_api_key: boolean;
  connected: boolean;
  auth_mode: "oauth" | "api_key" | null;
  expires_at: string | null;
  connected_at: string | null;
  last_tested_at: string | null;
  last_error: string | null;
  tool_count: number;
  tools: { name: string; description: string }[];
}

interface OAuthMetadata {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
}

class McpHttpError extends Error {
  readonly status: number;
  readonly retryAfter: string | null;

  constructor(message: string, status: number, retryAfter: string | null = null) {
    super(message);
    this.name = "McpHttpError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomBase64Url(numBytes: number): string {
  const buf = new Uint8Array(numBytes);
  crypto.getRandomValues(buf);
  return toBase64Url(buf);
}

async function createPkcePair(): Promise<{ codeVerifier: string; codeChallenge: string }> {
  const codeVerifier = randomBase64Url(32);
  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoded));
  return { codeVerifier, codeChallenge: toBase64Url(digest) };
}

function isRegionBlockedResponse(status: number, text: string): boolean {
  if (status !== 403) return false;
  return /region_block|Denied by region_block|access denied/i.test(text);
}

function formatRegionBlockMessage(provider: QuestionBankProviderId): string {
  const name = QUESTION_BANK_PROVIDERS[provider].shortName;
  return `${name}接口仅开放中国大陆 IP 访问，当前海外云端节点被站点 CDN 拦截（region_block）；手机端会自动通过本机国内网络完成授权，日常调用请保持电脑端 EduPi 在线或使用不受地域限制的菁优网。`;
}

async function fetchJsonSafe(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15_000,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null; text: string; regionBlocked: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...init, signal: controller.signal });
    const text = await resp.text();
    let data: Record<string, unknown> | null = null;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      // Non-JSON payload
    }
    return { ok: resp.ok, status: resp.status, data, text, regionBlocked: isRegionBlockedResponse(resp.status, text) };
  } finally {
    clearTimeout(timer);
  }
}

async function discoverOAuthMetadata(provider: QuestionBankProviderId): Promise<OAuthMetadata> {
  const cfg = QUESTION_BANK_PROVIDERS[provider];
  const mcpOrigin = new URL(cfg.mcpUrl).origin;
  let authServer = cfg.defaultAuthServer;

  const prm = await fetchJsonSafe(`${mcpOrigin}/.well-known/oauth-protected-resource`, {
    headers: { Accept: "application/json" },
  }).catch(() => null);
  const servers = prm?.ok && Array.isArray(prm.data?.authorization_servers)
    ? prm.data.authorization_servers.filter((s): s is string => typeof s === "string" && /^https?:\/\//i.test(s))
    : [];
  if (servers.length > 0) {
    authServer = servers[0].replace(/\/+$/, "");
  }

  const asm = await fetchJsonSafe(`${authServer}/.well-known/oauth-authorization-server`, {
    headers: { Accept: "application/json" },
  }).catch(() => null);

  if (
    asm?.ok &&
    asm.data &&
    typeof asm.data.authorization_endpoint === "string" &&
    typeof asm.data.token_endpoint === "string" &&
    typeof asm.data.registration_endpoint === "string"
  ) {
    return {
      issuer: typeof asm.data.issuer === "string" ? asm.data.issuer : authServer,
      authorizationEndpoint: asm.data.authorization_endpoint,
      tokenEndpoint: asm.data.token_endpoint,
      registrationEndpoint: asm.data.registration_endpoint,
    };
  }

  return {
    issuer: authServer,
    authorizationEndpoint: `${authServer}/oauth/authorize`,
    tokenEndpoint: `${authServer}/oauth/token`,
    registrationEndpoint: `${authServer}/oauth/register`,
  };
}

async function registerDynamicClient(
  provider: QuestionBankProviderId,
  metadata: OAuthMetadata,
  redirectUri: string,
): Promise<{ clientId: string; scope?: string }> {
  const res = await fetchJsonSafe(metadata.registrationEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      client_name: "EduPi Mobile",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  if (res.regionBlocked) {
    throw new Error(formatRegionBlockMessage(provider));
  }
  if (!res.ok || typeof res.data?.client_id !== "string" || !res.data.client_id.trim()) {
    const detail = (res.data?.error_description || res.data?.error || res.text || `HTTP ${res.status}`) as string;
    throw new Error(`动态注册客户端失败：${String(detail).slice(0, 180)}`);
  }
  return {
    clientId: res.data.client_id.trim(),
    scope: typeof res.data.scope === "string" ? res.data.scope : undefined,
  };
}

async function exchangeCodeForTokens(params: {
  tokenEndpoint: string;
  clientId: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<{ accessToken: string; refreshToken?: string; expiresAt: string | null; scope: string | null }> {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: params.clientId,
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  });
  const res = await fetchJsonSafe(params.tokenEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: form.toString(),
  });
  if (!res.ok || typeof res.data?.access_token !== "string" || !res.data.access_token.trim()) {
    const detail = (res.data?.error_description || res.data?.error || res.text || `HTTP ${res.status}`) as string;
    throw new Error(`授权码换取凭证失败：${String(detail).slice(0, 180)}`);
  }
  const expiresIn = typeof res.data.expires_in === "number" && Number.isFinite(res.data.expires_in)
    ? res.data.expires_in
    : null;
  return {
    accessToken: res.data.access_token.trim(),
    refreshToken: typeof res.data.refresh_token === "string" && res.data.refresh_token.trim()
      ? res.data.refresh_token.trim()
      : undefined,
    expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
    scope: typeof res.data.scope === "string" ? res.data.scope : null,
  };
}

async function refreshOAuthToken(params: {
  tokenEndpoint: string;
  clientId: string;
  refreshToken: string;
}): Promise<{ accessToken: string; refreshToken?: string; expiresAt: string | null; scope: string | null }> {
  const form = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: params.clientId,
    refresh_token: params.refreshToken,
  });
  const res = await fetchJsonSafe(params.tokenEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: form.toString(),
  });
  if (!res.ok || typeof res.data?.access_token !== "string" || !res.data.access_token.trim()) {
    const detail = (res.data?.error_description || res.data?.error || res.text || `HTTP ${res.status}`) as string;
    throw new Error(`刷新授权令牌失败：${String(detail).slice(0, 180)}`);
  }
  const expiresIn = typeof res.data.expires_in === "number" && Number.isFinite(res.data.expires_in)
    ? res.data.expires_in
    : null;
  return {
    accessToken: res.data.access_token.trim(),
    refreshToken: typeof res.data.refresh_token === "string" && res.data.refresh_token.trim()
      ? res.data.refresh_token.trim()
      : params.refreshToken,
    expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
    scope: typeof res.data.scope === "string" ? res.data.scope : null,
  };
}

function parseMcpResponseBody(rawText: string, contentType: string | null): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) return {};
  if ((contentType || "").toLowerCase().includes("text/event-stream") || trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
    let lastPayload: Record<string, unknown> | null = null;
    for (const block of trimmed.split(/\r?\n\r?\n/)) {
      const dataLines = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .filter((line) => line && line !== "[DONE]");
      if (dataLines.length === 0) continue;
      try {
        const parsed = JSON.parse(dataLines.join("\n"));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          lastPayload = parsed as Record<string, unknown>;
        }
      } catch {
        // Ignore partial SSE comment frames
      }
    }
    if (lastPayload) return lastPayload;
    throw new Error("无法解析题库 MCP SSE 响应");
  }
  const parsed = JSON.parse(trimmed);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

async function mcpJsonRpcRequest(input: {
  mcpUrl: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  sessionId?: string | null;
  timeoutMs?: number;
}): Promise<{ payload: Record<string, unknown>; sessionId: string | null }> {
  const timeoutMs = input.timeoutMs ?? 25_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let resp: Response;
    try {
      resp = await fetch(input.mcpUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
          ...(input.sessionId ? { "Mcp-Session-Id": input.sessionId } : {}),
          ...input.headers,
        },
        body: JSON.stringify(input.body),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      if (
        (fetchErr instanceof Error && fetchErr.name === "AbortError") ||
        /abort|timed?\s*out/i.test(msg)
      ) {
        throw new Error(`题库 MCP 接口响应超时（已等待 ${Math.round(timeoutMs / 1000)} 秒），请稍后重试。`);
      }
      throw fetchErr;
    }
    const nextSessionId = resp.headers.get("mcp-session-id") || input.sessionId || null;
    const text = await resp.text();
    if (!resp.ok) {
      if (isRegionBlockedResponse(resp.status, text)) {
        const providerId: QuestionBankProviderId = input.mcpUrl.includes("21cnjy") ? "21cnjy" : "jyeoo";
        throw new McpHttpError(formatRegionBlockMessage(providerId), 403, null);
      }
      throw new McpHttpError(
        text.trim().slice(0, 240) || `MCP HTTP ${resp.status}`,
        resp.status,
        resp.headers.get("retry-after"),
      );
    }
    if (!text.trim() || resp.status === 202) {
      return { payload: {}, sessionId: nextSessionId };
    }
    const payload = parseMcpResponseBody(text, resp.headers.get("content-type"));
    if (payload.error && typeof payload.error === "object") {
      const errObj = payload.error as { message?: string; code?: number };
      throw new Error(errObj.message || `MCP JSON-RPC 错误 (${errObj.code ?? "unknown"})`);
    }
    return { payload, sessionId: nextSessionId };
  } finally {
    clearTimeout(timer);
  }
}

function buildAuthHeaders(provider: QuestionBankProviderId, creds: StoredCredentials): Record<string, string> {
  const cfg = QUESTION_BANK_PROVIDERS[provider];
  if (creds.authMode === "api_key" && creds.apiKey) {
    return { [cfg.apiKeyHeader || "X-Api-Key"]: creds.apiKey };
  }
  if (creds.accessToken) {
    return { Authorization: `Bearer ${creds.accessToken}` };
  }
  throw new Error(`${cfg.shortName}尚未授权连接`);
}

async function runMcpSession<T>(
  provider: QuestionBankProviderId,
  creds: StoredCredentials,
  fn: (sessionId: string | null, headers: Record<string, string>) => Promise<T>,
): Promise<T> {
  const cfg = QUESTION_BANK_PROVIDERS[provider];
  const headers = buildAuthHeaders(provider, creds);
  const initRes = await mcpJsonRpcRequest({
    mcpUrl: cfg.mcpUrl,
    headers,
    body: {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "EduPi Cloud", version: "1.0.0" },
      },
    },
  });
  await mcpJsonRpcRequest({
    mcpUrl: cfg.mcpUrl,
    headers,
    sessionId: initRes.sessionId,
    body: { jsonrpc: "2.0", method: "notifications/initialized" },
  }).catch(() => {});

  try {
    return await fn(initRes.sessionId, headers);
  } finally {
    if (initRes.sessionId) {
      await fetch(cfg.mcpUrl, {
        method: "DELETE",
        headers: { ...headers, "Mcp-Session-Id": initRes.sessionId },
      }).catch(() => {});
    }
  }
}

async function readConnectorRow(
  adminDb: AdminDb,
  workspaceId: string,
  provider: QuestionBankProviderId,
) {
  const { data } = await adminDb
    .from("workspace_connectors")
    .select("enabled,credentials_json,meta_json,last_status,last_error,last_tested_at,updated_at")
    .eq("workspace_id", workspaceId)
    .eq("connector_id", provider)
    .maybeSingle();
  if (!data) return null;
  const typed = data as {
    enabled?: boolean;
    credentials_json?: StoredCredentials | null;
    meta_json?: StoredMeta | null;
    last_status?: string | null;
    last_error?: string | null;
    last_tested_at?: string | null;
    updated_at?: string | null;
  };
  return {
    ...typed,
    credentials_json: typed.credentials_json
      ? await decryptCredentialRecord(typed.credentials_json)
      : typed.credentials_json,
  };
}

function toPublicStatus(
  provider: QuestionBankProviderId,
  row: Awaited<ReturnType<typeof readConnectorRow>>,
): PublicQuestionBankStatus {
  const cfg = QUESTION_BANK_PROVIDERS[provider];
  const creds = (row?.credentials_json && typeof row.credentials_json === "object"
    ? row.credentials_json
    : {}) as StoredCredentials;
  const meta = (row?.meta_json && typeof row.meta_json === "object"
    ? row.meta_json
    : {}) as StoredMeta;
  const hasCreds = Boolean(
    (creds.authMode === "api_key" && creds.apiKey) || (creds.authMode === "oauth" && creds.accessToken),
  );
  const connected = hasCreds && row?.enabled !== false;
  const rawTools = Array.isArray(meta.tools) ? meta.tools : [];
  return {
    id: cfg.id,
    name: cfg.name,
    short_name: cfg.shortName,
    tagline: cfg.tagline,
    note: cfg.note,
    supports_api_key: cfg.supportsApiKey,
    connected,
    auth_mode: connected ? (creds.authMode ?? null) : null,
    expires_at: connected ? (creds.expiresAt ?? null) : null,
    connected_at: connected ? (creds.connectedAt ?? null) : null,
    last_tested_at: row?.last_tested_at ?? null,
    last_error: row?.last_error ?? null,
    tool_count: connected ? rawTools.length : 0,
    tools: connected
      ? rawTools
          .filter((t) => t && typeof t.name === "string")
          .map((t) => ({ name: t.name, description: typeof t.description === "string" ? t.description : "" }))
      : [],
  };
}

export async function listQuestionBankStatusesCloud(
  adminDb: AdminDb,
  workspaceId: string,
): Promise<PublicQuestionBankStatus[]> {
  const { data } = await adminDb
    .from("workspace_connectors")
    .select("connector_id,enabled,credentials_json,meta_json,last_status,last_error,last_tested_at,updated_at")
    .eq("workspace_id", workspaceId)
    .in("connector_id", QUESTION_BANK_PROVIDER_IDS);

  const byId = new Map<string, Awaited<ReturnType<typeof readConnectorRow>>>();
  const decryptedRows = await Promise.all(
    ((data || []) as Array<Record<string, unknown>>).map(async (row) => ({
      ...row,
      credentials_json:
        row.credentials_json && typeof row.credentials_json === "object"
          ? await decryptCredentialRecord(row.credentials_json as StoredCredentials)
          : row.credentials_json,
    })),
  );
  for (const row of decryptedRows) {
    if (typeof row.connector_id === "string") {
      byId.set(row.connector_id, row as Awaited<ReturnType<typeof readConnectorRow>>);
    }
  }
  return QUESTION_BANK_PROVIDER_IDS.map((id) => toPublicStatus(id, byId.get(id) ?? null));
}

export async function startQuestionBankOAuthCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  actorId: string;
  provider: QuestionBankProviderId;
}): Promise<{
  provider: QuestionBankProviderId;
  authorize_url: string;
  redirect_uri: string;
  state: string;
  expires_in_sec: number;
}> {
  const cfg = QUESTION_BANK_PROVIDERS[params.provider];
  const metadata = await discoverOAuthMetadata(params.provider);
  const registered = await registerDynamicClient(params.provider, metadata, MOBILE_OAUTH_REDIRECT_URI);
  const { codeVerifier, codeChallenge } = await createPkcePair();
  const state = randomBase64Url(18);
  const scope = cfg.defaultScopes ?? registered.scope;

  const authUrl = new URL(metadata.authorizationEndpoint);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", registered.clientId);
  authUrl.searchParams.set("redirect_uri", MOBILE_OAUTH_REDIRECT_URI);
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  if (scope) authUrl.searchParams.set("scope", scope);

  const existing = await readConnectorRow(params.adminDb, params.workspaceId, params.provider);
  const prevMeta = (existing?.meta_json && typeof existing.meta_json === "object"
    ? existing.meta_json
    : {}) as StoredMeta;
  const nowIso = new Date().toISOString();

  await params.adminDb.from("workspace_connectors").upsert(
    {
      workspace_id: params.workspaceId,
      connector_id: params.provider,
      display_name: cfg.name,
      category: "question_bank",
      enabled: existing?.enabled ?? false,
      credentials_json: await encryptCredentialRecord(existing?.credentials_json ?? {}, "credentials"),
      meta_json: {
        ...prevMeta,
        pending_oauth: {
          state,
          code_verifier: codeVerifier,
          client_id: registered.clientId,
          redirect_uri: MOBILE_OAUTH_REDIRECT_URI,
          token_endpoint: metadata.tokenEndpoint,
          created_at: nowIso,
        },
      },
      last_status: existing?.last_status ?? "pending_oauth",
      last_error: null,
      updated_by: params.actorId,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,connector_id" },
  );

  return {
    provider: params.provider,
    authorize_url: authUrl.toString(),
    redirect_uri: MOBILE_OAUTH_REDIRECT_URI,
    state,
    expires_in_sec: 600,
  };
}

async function fetchToolsWithCreds(
  provider: QuestionBankProviderId,
  creds: StoredCredentials,
): Promise<QuestionBankToolSummary[]> {
  const cfg = QUESTION_BANK_PROVIDERS[provider];
  return runMcpSession(provider, creds, async (sessionId, headers) => {
    const res = await mcpJsonRpcRequest({
      mcpUrl: cfg.mcpUrl,
      headers,
      sessionId,
      body: { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    });
    const resultObj = (res.payload.result && typeof res.payload.result === "object"
      ? res.payload.result
      : {}) as { tools?: Array<Record<string, unknown>> };
    const list = Array.isArray(resultObj.tools) ? resultObj.tools : [];
    return list
      .filter((t) => t && typeof t.name === "string")
      .map((t) => ({
        name: String(t.name),
        description: typeof t.description === "string" ? t.description : "",
        ...(t.inputSchema && typeof t.inputSchema === "object"
          ? { inputSchema: t.inputSchema as Record<string, unknown> }
          : {}),
      }));
  });
}

export async function exchangeQuestionBankOAuthCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  actorId: string;
  provider: QuestionBankProviderId;
  code: string;
  state: string;
}): Promise<{ providers: PublicQuestionBankStatus[]; toolCount: number }> {
  const cfg = QUESTION_BANK_PROVIDERS[params.provider];
  const existing = await readConnectorRow(params.adminDb, params.workspaceId, params.provider);
  const prevMeta = (existing?.meta_json && typeof existing.meta_json === "object"
    ? existing.meta_json
    : {}) as StoredMeta;
  const pending = prevMeta.pending_oauth;

  if (!pending || pending.state !== params.state) {
    throw new Error("授权状态已过期或不匹配，请重新发起授权");
  }
  const ageMs = Date.now() - Date.parse(pending.created_at || "");
  if (!Number.isFinite(ageMs) || ageMs > 15 * 60_000) {
    throw new Error("授权流程已超时，请重新点击连接");
  }

  const token = await exchangeCodeForTokens({
    tokenEndpoint: pending.token_endpoint,
    clientId: pending.client_id,
    code: params.code,
    redirectUri: pending.redirect_uri,
    codeVerifier: pending.code_verifier,
  });

  const nowIso = new Date().toISOString();
  const nextCreds: StoredCredentials = {
    authMode: "oauth",
    clientId: pending.client_id,
    redirectUri: pending.redirect_uri,
    tokenEndpoint: pending.token_endpoint,
    accessToken: token.accessToken,
    refreshToken: token.refreshToken,
    expiresAt: token.expiresAt,
    scope: token.scope,
    connectedAt: nowIso,
  };

  let tools: QuestionBankToolSummary[] = [];
  let testErr: string | null = null;
  try {
    tools = await fetchToolsWithCreds(params.provider, nextCreds);
  } catch (err) {
    testErr = err instanceof Error ? err.message : String(err);
  }

  await params.adminDb.from("workspace_connectors").upsert(
    {
      workspace_id: params.workspaceId,
      connector_id: params.provider,
      display_name: cfg.name,
      category: "question_bank",
      enabled: true,
      credentials_json: await encryptCredentialRecord(nextCreds, "credentials"),
      meta_json: {
        ...prevMeta,
        pending_oauth: null,
        tools,
        summary: `${cfg.shortName}已连接（${tools.length} 个工具）`,
      },
      last_status: testErr ? "warning" : "ok",
      last_error: testErr,
      last_tested_at: nowIso,
      updated_by: params.actorId,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,connector_id" },
  );

  return {
    providers: await listQuestionBankStatusesCloud(params.adminDb, params.workspaceId),
    toolCount: tools.length,
  };
}

export async function saveQuestionBankApiKeyCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  actorId: string;
  provider: QuestionBankProviderId;
  apiKey: string;
}): Promise<{ providers: PublicQuestionBankStatus[]; toolCount: number }> {
  const cfg = QUESTION_BANK_PROVIDERS[params.provider];
  if (!cfg.supportsApiKey) {
    throw new Error(`${cfg.shortName}仅支持 OAuth 授权登录，不支持 API Key`);
  }
  const cleaned = params.apiKey.trim();
  if (cleaned.length < 8) {
    throw new Error("请输入完整的 21世纪教育 MCP 密钥");
  }

  const nowIso = new Date().toISOString();
  const nextCreds: StoredCredentials = {
    authMode: "api_key",
    apiKey: cleaned,
    connectedAt: nowIso,
  };
  const tools = await fetchToolsWithCreds(params.provider, nextCreds);
  const existing = await readConnectorRow(params.adminDb, params.workspaceId, params.provider);
  const prevMeta = (existing?.meta_json && typeof existing.meta_json === "object"
    ? existing.meta_json
    : {}) as StoredMeta;

  await params.adminDb.from("workspace_connectors").upsert(
    {
      workspace_id: params.workspaceId,
      connector_id: params.provider,
      display_name: cfg.name,
      category: "question_bank",
      enabled: true,
      credentials_json: await encryptCredentialRecord(nextCreds, "credentials"),
      meta_json: {
        ...prevMeta,
        pending_oauth: null,
        tools,
        summary: `${cfg.shortName}密钥直连（${tools.length} 个工具）`,
      },
      last_status: "ok",
      last_error: null,
      last_tested_at: nowIso,
      updated_by: params.actorId,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,connector_id" },
  );

  return {
    providers: await listQuestionBankStatusesCloud(params.adminDb, params.workspaceId),
    toolCount: tools.length,
  };
}

function sanitizeQuestionBankTools(raw: unknown): QuestionBankToolSummary[] {
  if (!Array.isArray(raw)) return [];
  const out: QuestionBankToolSummary[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.name !== "string" || !rec.name.trim()) continue;
    let inputSchema: Record<string, unknown> | undefined;
    if (rec.inputSchema && typeof rec.inputSchema === "object" && !Array.isArray(rec.inputSchema)) {
      try {
        const serialized = JSON.stringify(rec.inputSchema);
        if (serialized.length <= 24_000) {
          inputSchema = rec.inputSchema as Record<string, unknown>;
        }
      } catch {
        // ignore unserializable schema
      }
    }
    out.push({
      name: rec.name.trim().slice(0, 120),
      description: typeof rec.description === "string" ? rec.description.slice(0, 2400) : "",
      ...(inputSchema ? { inputSchema } : {}),
    });
    if (out.length >= 40) break;
  }
  return out;
}

/**
 * Persists credentials already exchanged/verified on the teacher's Mainland-IP device
 * (used when overseas Cloud node hits site CDN region_block, e.g. 21cnjy.com).
 */
export async function saveQuestionBankClientCredentialsCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  actorId: string;
  provider: QuestionBankProviderId;
  authMode: "oauth" | "api_key";
  clientId?: string;
  redirectUri?: string;
  tokenEndpoint?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string | null;
  scope?: string | null;
  apiKey?: string;
  tools?: QuestionBankToolSummary[];
}): Promise<{ providers: PublicQuestionBankStatus[]; toolCount: number }> {
  const cfg = QUESTION_BANK_PROVIDERS[params.provider];
  if (params.authMode === "api_key") {
    if (!cfg.supportsApiKey) {
      throw new Error(`${cfg.shortName}不支持 API Key 连接`);
    }
    if (!params.apiKey || params.apiKey.trim().length < 8) {
      throw new Error("API Key 格式无效");
    }
  } else if (!params.accessToken || params.accessToken.trim().length < 8) {
    throw new Error("OAuth access_token 无效");
  }

  const nowIso = new Date().toISOString();
  const nextCreds: StoredCredentials = params.authMode === "api_key"
    ? {
        authMode: "api_key",
        apiKey: params.apiKey!.trim(),
        connectedAt: nowIso,
      }
    : {
        authMode: "oauth",
        clientId: params.clientId?.trim() || undefined,
        redirectUri: params.redirectUri?.trim() || MOBILE_OAUTH_REDIRECT_URI,
        tokenEndpoint: params.tokenEndpoint?.trim() || `${cfg.defaultAuthServer}/oauth/token`,
        accessToken: params.accessToken!.trim(),
        refreshToken: params.refreshToken?.trim() || undefined,
        expiresAt: params.expiresAt ?? null,
        scope: params.scope ?? null,
        connectedAt: nowIso,
      };

  const sanitizedTools = sanitizeQuestionBankTools(params.tools);

  const existing = await readConnectorRow(params.adminDb, params.workspaceId, params.provider);
  const prevMeta = (existing?.meta_json && typeof existing.meta_json === "object"
    ? existing.meta_json
    : {}) as StoredMeta;

  await params.adminDb.from("workspace_connectors").upsert(
    {
      workspace_id: params.workspaceId,
      connector_id: params.provider,
      display_name: cfg.name,
      category: "question_bank",
      enabled: true,
      credentials_json: await encryptCredentialRecord(nextCreds, "credentials"),
      meta_json: {
        ...prevMeta,
        pending_oauth: null,
        tools: sanitizedTools,
        summary: `${cfg.shortName}已通过本机国内网络授权（${sanitizedTools.length} 个工具）`,
      },
      last_status: "ok",
      last_error: null,
      last_tested_at: nowIso,
      updated_by: params.actorId,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,connector_id" },
  );

  return {
    providers: await listQuestionBankStatusesCloud(params.adminDb, params.workspaceId),
    toolCount: sanitizedTools.length,
  };
}

export async function disconnectQuestionBankCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  actorId: string;
  provider: QuestionBankProviderId;
}): Promise<{ providers: PublicQuestionBankStatus[] }> {
  const cfg = QUESTION_BANK_PROVIDERS[params.provider];
  const nowIso = new Date().toISOString();
  await params.adminDb.from("workspace_connectors").upsert(
    {
      workspace_id: params.workspaceId,
      connector_id: params.provider,
      display_name: cfg.name,
      category: "question_bank",
      enabled: false,
      credentials_json: {},
      meta_json: { pending_oauth: null, tools: [], summary: "已断开连接" },
      last_status: "disconnected",
      last_error: null,
      updated_by: params.actorId,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,connector_id" },
  );
  return {
    providers: await listQuestionBankStatusesCloud(params.adminDb, params.workspaceId),
  };
}

async function withAutoRefreshCreds<T>(params: {
  adminDb: AdminDb;
  workspaceId: string;
  provider: QuestionBankProviderId;
  run: (creds: StoredCredentials) => Promise<T>;
}): Promise<{ result: T; creds: StoredCredentials; meta: StoredMeta }> {
  const cfg = QUESTION_BANK_PROVIDERS[params.provider];
  const row = await readConnectorRow(params.adminDb, params.workspaceId, params.provider);
  const creds = (row?.credentials_json && typeof row.credentials_json === "object"
    ? { ...row.credentials_json }
    : {}) as StoredCredentials;
  const meta = (row?.meta_json && typeof row.meta_json === "object"
    ? { ...row.meta_json }
    : {}) as StoredMeta;

  const hasCreds = Boolean(
    (creds.authMode === "api_key" && creds.apiKey) || (creds.authMode === "oauth" && creds.accessToken),
  );
  if (!hasCreds || row?.enabled === false) {
    throw new Error(`${cfg.name}尚未连接。请打开「设置 → 题库与教学资源」完成授权。`);
  }

  const tryRefresh = async () => {
    if (creds.authMode !== "oauth" || !creds.refreshToken || !creds.tokenEndpoint || !creds.clientId) {
      throw new Error(`${cfg.shortName}授权已过期，请在「设置 → 题库与教学资源」重新登录授权。`);
    }
    const refreshed = await refreshOAuthToken({
      tokenEndpoint: creds.tokenEndpoint,
      clientId: creds.clientId,
      refreshToken: creds.refreshToken,
    });
    creds.accessToken = refreshed.accessToken;
    creds.refreshToken = refreshed.refreshToken ?? creds.refreshToken;
    creds.expiresAt = refreshed.expiresAt;
    creds.scope = refreshed.scope ?? creds.scope;
    await params.adminDb
      .from("workspace_connectors")
      .update({
        credentials_json: await encryptCredentialRecord(creds, "credentials"),
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", params.workspaceId)
      .eq("connector_id", params.provider);
  };

  if (creds.authMode === "oauth" && creds.expiresAt) {
    const expMs = Date.parse(creds.expiresAt);
    if (Number.isFinite(expMs) && expMs - Date.now() < 60_000 && creds.refreshToken) {
      await tryRefresh();
    }
  }

  try {
    const result = await params.run(creds);
    return { result, creds, meta };
  } catch (err) {
    if (err instanceof McpHttpError && err.status === 429) {
      // Rate limited: NEVER clear stored credentials!
      throw new Error(`${cfg.shortName}当前请求较频繁，请稍候片刻再试。`);
    }
    if (err instanceof McpHttpError && err.status === 401 && creds.authMode === "oauth" && creds.refreshToken) {
      await tryRefresh();
      const result = await params.run(creds);
      return { result, creds, meta };
    }
    throw err;
  }
}

function formatMcpToolCallResult(result: unknown): { ok: boolean; isError?: boolean; text: string; raw?: unknown } {
  const rec = (result && typeof result === "object" ? result : {}) as {
    content?: Array<{ type?: string; text?: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  };
  let text = "";
  if (Array.isArray(rec.content) && rec.content.length > 0) {
    text = rec.content
      .map((item) => (typeof item?.text === "string" ? item.text : JSON.stringify(item)))
      .filter(Boolean)
      .join("\n\n");
  }
  if (rec.structuredContent && typeof rec.structuredContent === "object") {
    const scJson = JSON.stringify(rec.structuredContent, null, 2);
    if (!text) {
      text = scJson;
    } else if (scJson.length <= 6000 && !text.includes(scJson.slice(0, 60))) {
      text = `${text}\n\n[structuredContent]\n${scJson}`;
    }
  }
  if (!text) {
    text = JSON.stringify(result, null, 2);
  }
  return {
    ok: !rec.isError,
    isError: Boolean(rec.isError),
    text: text.slice(0, 18_000),
  };
}

function shouldPreferDeviceBridge(provider: QuestionBankProviderId): boolean {
  return provider === "21cnjy";
}

async function dispatchDeviceMcpBridge(params: {
  adminDb: AdminDb;
  workspaceId: string;
  actorId?: string;
  provider: QuestionBankProviderId;
  mcpMethod: "tools/list" | "tools/call";
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  waitMs?: number;
}): Promise<Record<string, unknown>> {
  const cfg = QUESTION_BANK_PROVIDERS[params.provider];
  const row = await readConnectorRow(params.adminDb, params.workspaceId, params.provider);
  const creds = (row?.credentials_json && typeof row.credentials_json === "object"
    ? row.credentials_json
    : {}) as StoredCredentials;
  const hasCreds = Boolean(
    (creds.authMode === "api_key" && creds.apiKey) || (creds.authMode === "oauth" && creds.accessToken),
  );
  if (!hasCreds || row?.enabled === false) {
    throw new Error(`${cfg.name}尚未连接。请打开「设置 → 题库与教学资源」完成授权。`);
  }

  const requestId = `dmcp-${crypto.randomUUID().slice(0, 12)}`;
  const nowIso = new Date().toISOString();
  // SECURITY: NEVER persist API keys, OAuth tokens, or auth headers in core_rpc_bridge_queue!
  await params.adminDb.from("core_rpc_bridge_queue").insert({
    request_id: requestId,
    workspace_id: params.workspaceId,
    operation: DEVICE_MCP_OPERATION,
    payload: {
      provider: params.provider,
      mcp_method: params.mcpMethod,
      tool_name: params.toolName || null,
      tool_args: params.toolArgs || {},
    },
    status: "pending",
    created_by: params.actorId || null,
    created_at: nowIso,
    updated_at: nowIso,
  });

  const maxWait = Math.min(45_000, Math.max(5_000, params.waitMs ?? 28_000));
  const deadline = Date.now() + maxWait;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 300));
    const { data } = await params.adminDb
      .from("core_rpc_bridge_queue")
      .select("status,response_json,error_message")
      .eq("workspace_id", params.workspaceId)
      .eq("request_id", requestId)
      .maybeSingle();
    if (data?.status === "completed") {
      return (data.response_json && typeof data.response_json === "object"
        ? (data.response_json as Record<string, unknown>)
        : {});
    }
    if (data?.status === "failed") {
      throw new Error(String(data.error_message || `${cfg.shortName}本机执行失败，请稍后重试`));
    }
  }

  await params.adminDb
    .from("core_rpc_bridge_queue")
    .update({
      status: "expired",
      error_message: "device_mcp_bridge_timeout",
      updated_at: new Date().toISOString(),
    })
    .eq("workspace_id", params.workspaceId)
    .eq("request_id", requestId)
    .in("status", ["pending", "claimed"]);

  throw new Error(
    `${cfg.shortName}需要由您的手机（前台打开 EduPi）或电脑端 EduPi 在中国大陆网络下代为执行，当前等待 ${Math.round(maxWait / 1000)} 秒未收到设备响应。请保持手机 EduPi 在前台或开启电脑端后再试一次。`,
  );
}

export async function claimDeviceMcpCallCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  runtimeId: string;
}): Promise<{
  ok: true;
  claimed: null | {
    request_id: string;
    provider: QuestionBankProviderId;
    mcp_url: string;
    mcp_method: "tools/list" | "tools/call";
    tool_name: string | null;
    tool_args: Record<string, unknown>;
    auth_headers: Record<string, string>;
    oauth_refresh: {
      client_id: string;
      token_endpoint: string;
      refresh_token: string;
      redirect_uri: string;
    } | null;
  };
  external_send: false;
}> {
  const freshCutoffIso = new Date(Date.now() - 60_000).toISOString();
  const { data } = await params.adminDb
    .from("core_rpc_bridge_queue")
    .select("*")
    .eq("workspace_id", params.workspaceId)
    .eq("operation", DEVICE_MCP_OPERATION)
    .eq("status", "pending")
    .gte("created_at", freshCutoffIso)
    .order("created_at", { ascending: true })
    .limit(1);

  const row = Array.isArray(data) ? data[0] : null;
  if (!row || typeof row.request_id !== "string") {
    return { ok: true, claimed: null, external_send: false };
  }

  const { data: updated } = await params.adminDb
    .from("core_rpc_bridge_queue")
    .update({
      status: "claimed",
      claimed_by_runtime: params.runtimeId.slice(0, 120),
      updated_at: new Date().toISOString(),
    })
    .eq("workspace_id", params.workspaceId)
    .eq("request_id", row.request_id)
    .eq("status", "pending")
    .select("*")
    .maybeSingle();

  if (!updated) {
    return { ok: true, claimed: null, external_send: false };
  }

  const payload = (updated.payload && typeof updated.payload === "object"
    ? updated.payload
    : {}) as Record<string, unknown>;
  const provider = isQuestionBankProvider(payload.provider) ? payload.provider : null;
  const mcpMethod = payload.mcp_method === "tools/list" ? "tools/list" : "tools/call";
  if (!provider) {
    await params.adminDb
      .from("core_rpc_bridge_queue")
      .update({ status: "failed", error_message: "invalid_provider", updated_at: new Date().toISOString() })
      .eq("workspace_id", params.workspaceId)
      .eq("request_id", updated.request_id);
    return { ok: true, claimed: null, external_send: false };
  }

  const connRow = await readConnectorRow(params.adminDb, params.workspaceId, provider);
  const creds = (connRow?.credentials_json && typeof connRow.credentials_json === "object"
    ? connRow.credentials_json
    : {}) as StoredCredentials;

  let authHeaders: Record<string, string>;
  try {
    if (connRow?.enabled === false) {
      throw new Error(`${QUESTION_BANK_PROVIDERS[provider].shortName}尚未启用`);
    }
    authHeaders = buildAuthHeaders(provider, creds);
  } catch (err) {
    await params.adminDb
      .from("core_rpc_bridge_queue")
      .update({
        status: "failed",
        error_message: err instanceof Error ? err.message : "missing_credentials",
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", params.workspaceId)
      .eq("request_id", updated.request_id);
    return { ok: true, claimed: null, external_send: false };
  }

  const cfg = QUESTION_BANK_PROVIDERS[provider];
  return {
    ok: true,
    claimed: {
      request_id: String(updated.request_id),
      provider,
      mcp_url: cfg.mcpUrl,
      mcp_method: mcpMethod,
      tool_name: typeof payload.tool_name === "string" ? payload.tool_name : null,
      tool_args:
        payload.tool_args && typeof payload.tool_args === "object" && !Array.isArray(payload.tool_args)
          ? (payload.tool_args as Record<string, unknown>)
          : {},
      auth_headers: authHeaders,
      oauth_refresh:
        creds.authMode === "oauth" && creds.refreshToken && creds.clientId
          ? {
              client_id: creds.clientId,
              token_endpoint: creds.tokenEndpoint || `${cfg.defaultAuthServer}/oauth/token`,
              refresh_token: creds.refreshToken,
              redirect_uri: creds.redirectUri || MOBILE_OAUTH_REDIRECT_URI,
            }
          : null,
    },
    external_send: false,
  };
}

export async function completeDeviceMcpCallCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  actorId: string;
  requestId: string;
  ok: boolean;
  responseJson?: Record<string, unknown>;
  errorMessage?: string;
  refreshedOAuth?: {
    access_token?: string;
    refresh_token?: string;
    expires_at?: string | null;
    scope?: string | null;
  } | null;
}): Promise<{ ok: boolean; external_send: false }> {
  const { data: existingReq } = await params.adminDb
    .from("core_rpc_bridge_queue")
    .select("request_id,operation,payload,status")
    .eq("workspace_id", params.workspaceId)
    .eq("request_id", params.requestId)
    .eq("operation", DEVICE_MCP_OPERATION)
    .maybeSingle();

  if (!existingReq) {
    return { ok: false, external_send: false };
  }

  const payload = (existingReq.payload && typeof existingReq.payload === "object"
    ? existingReq.payload
    : {}) as Record<string, unknown>;
  const provider = isQuestionBankProvider(payload.provider) ? payload.provider : null;
  const nowIso = new Date().toISOString();

  // Persist refreshed OAuth token if device performed a Mainland-IP refresh
  if (provider && params.refreshedOAuth && typeof params.refreshedOAuth.access_token === "string" && params.refreshedOAuth.access_token.trim()) {
    const connRow = await readConnectorRow(params.adminDb, params.workspaceId, provider);
    if (connRow && connRow.credentials_json && typeof connRow.credentials_json === "object") {
      const nextCreds: StoredCredentials = {
        ...connRow.credentials_json,
        accessToken: params.refreshedOAuth.access_token.trim(),
        ...(typeof params.refreshedOAuth.refresh_token === "string" && params.refreshedOAuth.refresh_token.trim()
          ? { refreshToken: params.refreshedOAuth.refresh_token.trim() }
          : {}),
        ...(params.refreshedOAuth.expires_at !== undefined ? { expiresAt: params.refreshedOAuth.expires_at } : {}),
        ...(params.refreshedOAuth.scope !== undefined ? { scope: params.refreshedOAuth.scope } : {}),
      };
      await params.adminDb
        .from("workspace_connectors")
        .update({
          credentials_json: await encryptCredentialRecord(nextCreds, "credentials"),
          last_error: null,
          updated_by: params.actorId,
          updated_at: nowIso,
        })
        .eq("workspace_id", params.workspaceId)
        .eq("connector_id", provider);
    }
  }

  // Persist discovered tools (including inputSchema) when tools/list completes via device bridge
  if (provider && params.ok && payload.mcp_method === "tools/list" && Array.isArray(params.responseJson?.tools)) {
    const sanitized = sanitizeQuestionBankTools(params.responseJson.tools);
    if (sanitized.length > 0) {
      const connRow = await readConnectorRow(params.adminDb, params.workspaceId, provider);
      const prevMeta = (connRow?.meta_json && typeof connRow.meta_json === "object"
        ? connRow.meta_json
        : {}) as StoredMeta;
      await params.adminDb
        .from("workspace_connectors")
        .update({
          meta_json: {
            ...prevMeta,
            tools: sanitized,
            summary: `${QUESTION_BANK_PROVIDERS[provider].shortName}已通过本机国内网络同步（${sanitized.length} 个工具）`,
          },
          last_status: "ok",
          last_error: null,
          last_tested_at: nowIso,
          updated_by: params.actorId,
          updated_at: nowIso,
        })
        .eq("workspace_id", params.workspaceId)
        .eq("connector_id", provider);
    }
  }

  const { data: doneRow } = await params.adminDb
    .from("core_rpc_bridge_queue")
    .update({
      status: params.ok ? "completed" : "failed",
      response_json: params.responseJson ?? null,
      error_message: params.errorMessage ? params.errorMessage.slice(0, 600) : null,
      updated_at: nowIso,
    })
    .eq("workspace_id", params.workspaceId)
    .eq("request_id", params.requestId)
    .eq("operation", DEVICE_MCP_OPERATION)
    .select("request_id")
    .maybeSingle();

  return { ok: Boolean(doneRow), external_send: false };
}

export async function testAndListQuestionBankToolsCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  provider: QuestionBankProviderId;
  actorId?: string;
  allowCached?: boolean;
}): Promise<{ tools: QuestionBankToolSummary[]; providers: PublicQuestionBankStatus[] }> {
  const row = await readConnectorRow(params.adminDb, params.workspaceId, params.provider);
  const cachedMeta = (row?.meta_json && typeof row.meta_json === "object" ? row.meta_json : {}) as StoredMeta;
  const cachedTools = sanitizeQuestionBankTools(cachedMeta.tools);

  // For Mainland-only providers (e.g. 21cnjy), return full cached catalog (with inputSchema) instantaneously,
  // or bridge to the teacher's active iPhone/Desktop on Mainland China IP!
  if (shouldPreferDeviceBridge(params.provider)) {
    const hasSchema = cachedTools.length > 0 && cachedTools.some((t) => Boolean(t.inputSchema));
    if (params.allowCached && hasSchema) {
      return {
        tools: cachedTools,
        providers: await listQuestionBankStatusesCloud(params.adminDb, params.workspaceId),
      };
    }
    const bridgeRes = await dispatchDeviceMcpBridge({
      adminDb: params.adminDb,
      workspaceId: params.workspaceId,
      actorId: params.actorId,
      provider: params.provider,
      mcpMethod: "tools/list",
      waitMs: 24_000,
    });
    const tools = sanitizeQuestionBankTools(bridgeRes.tools);
    return {
      tools: tools.length > 0 ? tools : cachedTools,
      providers: await listQuestionBankStatusesCloud(params.adminDb, params.workspaceId),
    };
  }

  let tools: QuestionBankToolSummary[];
  let meta: StoredMeta;
  try {
    const res = await withAutoRefreshCreds({
      adminDb: params.adminDb,
      workspaceId: params.workspaceId,
      provider: params.provider,
      run: (creds) => fetchToolsWithCreds(params.provider, creds),
    });
    tools = res.result;
    meta = res.meta;
  } catch (err) {
    if (err instanceof McpHttpError && err.status === 403 && /region_block|中国大陆/i.test(err.message)) {
      const bridgeRes = await dispatchDeviceMcpBridge({
        adminDb: params.adminDb,
        workspaceId: params.workspaceId,
        actorId: params.actorId,
        provider: params.provider,
        mcpMethod: "tools/list",
        waitMs: 24_000,
      });
      const bridgedTools = sanitizeQuestionBankTools(bridgeRes.tools);
      return {
        tools: bridgedTools.length > 0 ? bridgedTools : cachedTools,
        providers: await listQuestionBankStatusesCloud(params.adminDb, params.workspaceId),
      };
    }
    throw err;
  }

  const nowIso = new Date().toISOString();
  await params.adminDb
    .from("workspace_connectors")
    .update({
      meta_json: {
        ...meta,
        tools,
        summary: `${QUESTION_BANK_PROVIDERS[params.provider].shortName}已连接（${tools.length} 个工具）`,
      },
      last_status: "ok",
      last_error: null,
      last_tested_at: nowIso,
      updated_at: nowIso,
    })
    .eq("workspace_id", params.workspaceId)
    .eq("connector_id", params.provider);

  return {
    tools,
    providers: await listQuestionBankStatusesCloud(params.adminDb, params.workspaceId),
  };
}

export async function callQuestionBankToolCloud(params: {
  adminDb: AdminDb;
  workspaceId: string;
  provider: QuestionBankProviderId;
  toolName: string;
  toolArgs: Record<string, unknown>;
  actorId?: string;
}): Promise<{ ok: boolean; isError?: boolean; text: string; raw?: unknown }> {
  if (shouldPreferDeviceBridge(params.provider)) {
    const bridgeRes = await dispatchDeviceMcpBridge({
      adminDb: params.adminDb,
      workspaceId: params.workspaceId,
      actorId: params.actorId,
      provider: params.provider,
      mcpMethod: "tools/call",
      toolName: params.toolName,
      toolArgs: params.toolArgs,
      waitMs: 32_000,
    });
    return formatMcpToolCallResult(bridgeRes.result ?? bridgeRes);
  }

  const cfg = QUESTION_BANK_PROVIDERS[params.provider];
  // Jyeoo AI paper generation (`create_paper`) routinely takes 45-90s; give it a generous 110s timeout.
  const callTimeoutMs = params.toolName === "create_paper" ? 110_000 : 45_000;
  try {
    const { result } = await withAutoRefreshCreds({
      adminDb: params.adminDb,
      workspaceId: params.workspaceId,
      provider: params.provider,
      run: (creds) =>
        runMcpSession(params.provider, creds, async (sessionId, headers) => {
          const res = await mcpJsonRpcRequest({
            mcpUrl: cfg.mcpUrl,
            headers,
            sessionId,
            body: {
              jsonrpc: "2.0",
              id: 3,
              method: "tools/call",
              params: {
                name: params.toolName,
                arguments: params.toolArgs,
              },
            },
            timeoutMs: callTimeoutMs,
          });
          return res.payload.result ?? {};
        }),
    });
    return formatMcpToolCallResult(result);
  } catch (err) {
    if (err instanceof McpHttpError && err.status === 403 && /region_block|中国大陆/i.test(err.message)) {
      const bridgeRes = await dispatchDeviceMcpBridge({
        adminDb: params.adminDb,
        workspaceId: params.workspaceId,
        actorId: params.actorId,
        provider: params.provider,
        mcpMethod: "tools/call",
        toolName: params.toolName,
        toolArgs: params.toolArgs,
        waitMs: 32_000,
      });
      return formatMcpToolCallResult(bridgeRes.result ?? bridgeRes);
    }
    throw err;
  }
}
