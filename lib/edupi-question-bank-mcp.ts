import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import QRCode from "qrcode";

export type QuestionBankProviderId = "jyeoo" | "21cnjy";

export type QuestionBankProviderConfig = {
  id: QuestionBankProviderId;
  name: string;
  shortName: string;
  tagline: string;
  mcpUrl: string;
  defaultAuthServer: string;
  defaultScopes?: string;
  supportsApiKey: boolean;
  apiKeyHeader?: string;
  note: string;
};

export const QUESTION_BANK_PROVIDERS: Record<QuestionBankProviderId, QuestionBankProviderConfig> = {
  jyeoo: {
    id: "jyeoo",
    name: "菁优网（yoyoai）",
    shortName: "菁优网",
    tagline: "全国各学科真题试卷检索、智能组卷与双向细目表",
    mcpUrl: "https://api.jyeoo.com/mcp",
    defaultAuthServer: "https://api.jyeoo.com",
    defaultScopes: "mcp:tools offline_access",
    supportsApiKey: false,
    note: "支持微信扫码、手机号验证码或密码登录授权。",
  },
  "21cnjy": {
    id: "21cnjy",
    name: "21世纪教育",
    shortName: "21世纪教育",
    tagline: "K12 课件、教案、试卷与教学素材检索及下载",
    mcpUrl: "https://mcp.21cnjy.com/mcp",
    defaultAuthServer: "https://www.21cnjy.com",
    supportsApiKey: true,
    apiKeyHeader: "X-Api-Key",
    note: "搜索与预览普通账号即用；下载资源包需校网通（学校机构）账号，也支持直接粘贴 MCP 密钥。",
  },
};

export const QUESTION_BANK_PROVIDER_IDS: QuestionBankProviderId[] = ["jyeoo", "21cnjy"];

export function isQuestionBankProvider(value: unknown): value is QuestionBankProviderId {
  return value === "jyeoo" || value === "21cnjy";
}

export type OAuthMetadata = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
  scopesSupported?: string[];
};

export type QuestionBankToolSummary = {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
};

export type StoredQuestionBankRecord = {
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
  connectedAt: string;
  updatedAt: string;
  lastTestedAt?: string | null;
  lastError?: string | null;
  tools?: QuestionBankToolSummary[];
};

type StoredQuestionBankFile = {
  version: 1;
  providers: Partial<Record<QuestionBankProviderId, StoredQuestionBankRecord>>;
};

export type PublicQuestionBankStatus = {
  id: QuestionBankProviderId;
  name: string;
  shortName: string;
  tagline: string;
  note: string;
  supportsApiKey: boolean;
  connected: boolean;
  authMode: "oauth" | "api_key" | null;
  expiresAt: string | null;
  connectedAt: string | null;
  lastTestedAt: string | null;
  lastError: string | null;
  toolCount: number;
  tools: Array<{ name: string; description: string }>;
  pendingFlow: {
    flowId: string;
    status: "waiting" | "exchanging" | "connected" | "error";
    authorizeUrl: string;
    qrDataUrl: string;
    callbackUrl: string;
    startedAt: string;
    error: string | null;
  } | null;
};

type ActiveOAuthFlow = {
  flowId: string;
  provider: QuestionBankProviderId;
  state: string;
  codeVerifier: string;
  clientId: string;
  redirectUri: string;
  tokenEndpoint: string;
  authorizeUrl: string;
  qrDataUrl: string;
  startedAt: string;
  status: "waiting" | "exchanging" | "connected" | "error";
  error: string | null;
  server: http.Server | null;
  timer: ReturnType<typeof setTimeout> | null;
};

type FetchLike = typeof fetch;

export type QuestionBankMcpOptions = {
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
};

const FLOW_TTL_MS = 5 * 60_000;
const MCP_PROTOCOL_VERSION = "2025-03-26";
const sharedGlobal = globalThis as typeof globalThis & {
  __edupiQuestionBankFlows?: Map<string, ActiveOAuthFlow>;
};

function activeFlowRegistry(): Map<string, ActiveOAuthFlow> {
  return (sharedGlobal.__edupiQuestionBankFlows ??= new Map<string, ActiveOAuthFlow>());
}

function flowRegistryKey(dataRoot: string, provider: QuestionBankProviderId): string {
  return `${path.resolve(dataRoot)}::${provider}`;
}

export function storeFilePath(dataRoot: string): string {
  return path.join(path.resolve(dataRoot), ".edupi", "connectors", "question-banks.json");
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function readStoredQuestionBanks(dataRoot: string): StoredQuestionBankFile {
  const file = storeFilePath(dataRoot);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as StoredQuestionBankFile;
    if (parsed && parsed.version === 1 && parsed.providers && typeof parsed.providers === "object") {
      return parsed;
    }
  } catch {
    // Missing or unreadable file returns clean empty state.
  }
  return { version: 1, providers: {} };
}

export function writeStoredQuestionBanks(dataRoot: string, next: StoredQuestionBankFile): void {
  const file = storeFilePath(dataRoot);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, file);
}

export function updateStoredProvider(
  dataRoot: string,
  provider: QuestionBankProviderId,
  record: StoredQuestionBankRecord | null,
): void {
  const current = readStoredQuestionBanks(dataRoot);
  const providers = { ...current.providers };
  if (record === null) delete providers[provider];
  else providers[provider] = record;
  writeStoredQuestionBanks(dataRoot, { version: 1, providers });
}

export async function discoverOAuthMetadata(
  provider: QuestionBankProviderId,
  options: { fetchImpl?: FetchLike; signal?: AbortSignal; mcpUrlOverride?: string; authServerOverride?: string } = {},
): Promise<OAuthMetadata> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const config = QUESTION_BANK_PROVIDERS[provider];
  const mcpUrl = options.mcpUrlOverride ?? config.mcpUrl;
  let authServer = options.authServerOverride ?? config.defaultAuthServer;

  try {
    const resourceOrigin = new URL(mcpUrl).origin;
    const prRes = await fetchImpl(`${resourceOrigin}/.well-known/oauth-protected-resource`, {
      headers: { Accept: "application/json" },
      signal: options.signal ?? AbortSignal.timeout(8_000),
    });
    if (prRes.ok) {
      const pr = await prRes.json() as { authorization_servers?: unknown };
      if (Array.isArray(pr.authorization_servers) && typeof pr.authorization_servers[0] === "string" && pr.authorization_servers[0].startsWith("http")) {
        authServer = pr.authorization_servers[0].replace(/\/$/, "");
      }
    }
  } catch {
    // Fall back to known authServer.
  }

  const metaRes = await fetchImpl(`${authServer.replace(/\/$/, "")}/.well-known/oauth-authorization-server`, {
    headers: { Accept: "application/json" },
    signal: options.signal ?? AbortSignal.timeout(8_000),
  });
  if (!metaRes.ok) {
    throw new Error(`无法获取 ${config.shortName} OAuth 授权配置（HTTP ${metaRes.status}）`);
  }
  const meta = await metaRes.json() as Record<string, unknown>;
  const authorizationEndpoint = typeof meta.authorization_endpoint === "string" ? meta.authorization_endpoint : "";
  const tokenEndpoint = typeof meta.token_endpoint === "string" ? meta.token_endpoint : "";
  const registrationEndpoint = typeof meta.registration_endpoint === "string" ? meta.registration_endpoint : "";
  if (!authorizationEndpoint || !tokenEndpoint || !registrationEndpoint) {
    throw new Error(`${config.shortName} OAuth 元数据不完整`);
  }
  return {
    issuer: typeof meta.issuer === "string" ? meta.issuer : authServer,
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    scopesSupported: Array.isArray(meta.scopes_supported)
      ? meta.scopes_supported.filter((item): item is string => typeof item === "string")
      : undefined,
  };
}

export async function registerDynamicOAuthClient(
  metadata: OAuthMetadata,
  redirectUri: string,
  options: { clientName?: string; fetchImpl?: FetchLike; signal?: AbortSignal } = {},
): Promise<{ clientId: string; scope?: string }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(metadata.registrationEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_name: options.clientName ?? "EduPi",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
    signal: options.signal ?? AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`动态客户端注册失败（HTTP ${response.status}）${detail ? `：${detail.slice(0, 140)}` : ""}`);
  }
  const body = await response.json() as { client_id?: unknown; scope?: unknown };
  if (typeof body.client_id !== "string" || !body.client_id.trim()) {
    throw new Error("OAuth 注册未返回有效的 client_id");
  }
  return {
    clientId: body.client_id.trim(),
    scope: typeof body.scope === "string" ? body.scope.trim() : undefined,
  };
}

export function buildAuthorizeUrl(input: {
  metadata: OAuthMetadata;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scope?: string;
}): string {
  const url = new URL(input.metadata.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (input.scope?.trim()) url.searchParams.set("scope", input.scope.trim());
  return url.toString();
}

export async function exchangeAuthorizationCode(input: {
  tokenEndpoint: string;
  clientId: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
}): Promise<{ accessToken: string; refreshToken?: string; expiresAt: string | null; scope: string | null }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
    code_verifier: input.codeVerifier,
  });
  const response = await fetchImpl(input.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: form.toString(),
    signal: input.signal ?? AbortSignal.timeout(12_000),
  });
  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  try { parsed = JSON.parse(text) as Record<string, unknown>; } catch { /* plain text error */ }
  if (!response.ok || typeof parsed.access_token !== "string" || !parsed.access_token) {
    const desc = typeof parsed.error_description === "string" ? parsed.error_description
      : typeof parsed.error === "string" ? parsed.error : text.slice(0, 140);
    throw new Error(`换取访问令牌失败（HTTP ${response.status}）${desc ? `：${desc}` : ""}`);
  }
  const expiresIn = typeof parsed.expires_in === "number" && Number.isFinite(parsed.expires_in) ? parsed.expires_in : null;
  return {
    accessToken: parsed.access_token,
    refreshToken: typeof parsed.refresh_token === "string" && parsed.refresh_token ? parsed.refresh_token : undefined,
    expiresAt: expiresIn && expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
    scope: typeof parsed.scope === "string" ? parsed.scope : null,
  };
}

export async function refreshOAuthAccessToken(input: {
  tokenEndpoint: string;
  clientId: string;
  refreshToken: string;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
}): Promise<{ accessToken: string; refreshToken?: string; expiresAt: string | null; scope: string | null }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const form = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    client_id: input.clientId,
  });
  const response = await fetchImpl(input.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: form.toString(),
    signal: input.signal ?? AbortSignal.timeout(12_000),
  });
  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  try { parsed = JSON.parse(text) as Record<string, unknown>; } catch { /* ignore */ }
  if (!response.ok || typeof parsed.access_token !== "string" || !parsed.access_token) {
    throw new Error(`刷新授权令牌失败（HTTP ${response.status}），请重新登录授权`);
  }
  const expiresIn = typeof parsed.expires_in === "number" && Number.isFinite(parsed.expires_in) ? parsed.expires_in : null;
  return {
    accessToken: parsed.access_token,
    refreshToken: typeof parsed.refresh_token === "string" && parsed.refresh_token ? parsed.refresh_token : input.refreshToken,
    expiresAt: expiresIn && expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
    scope: typeof parsed.scope === "string" ? parsed.scope : null,
  };
}

export function parseMcpResponseBody(rawText: string, contentType: string | null): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) return {};
  if ((contentType || "").toLowerCase().includes("text/event-stream") || trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
    const blocks = trimmed.split(/\r?\n\r?\n/);
    let lastJson: Record<string, unknown> | null = null;
    for (const block of blocks) {
      const dataLines = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .filter(Boolean);
      if (dataLines.length === 0) continue;
      const joined = dataLines.join("\n");
      if (joined === "[DONE]") continue;
      try {
        const parsed = JSON.parse(joined) as Record<string, unknown>;
        if (parsed && typeof parsed === "object") lastJson = parsed;
      } catch {
        // Ignore non-JSON SSE keepalive comments/lines.
      }
    }
    if (lastJson) return lastJson;
  }
  return JSON.parse(trimmed) as Record<string, unknown>;
}

export class McpHttpError extends Error {
  readonly status: number;
  readonly retryAfter?: string | null;

  constructor(
    message: string,
    status: number,
    retryAfter?: string | null,
  ) {
    super(message);
    this.name = "McpHttpError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function mcpJsonRpcRequest(input: {
  mcpUrl: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  sessionId?: string | null;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
}): Promise<{ payload: Record<string, unknown>; sessionId: string | null }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(input.mcpUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...input.headers,
      ...(input.sessionId ? { "Mcp-Session-Id": input.sessionId } : {}),
    },
    body: JSON.stringify(input.body),
    signal: input.signal ?? AbortSignal.timeout(25_000),
  });
  const nextSessionId = response.headers.get("mcp-session-id") || input.sessionId || null;
  const text = await response.text();
  if (response.status === 401) {
    throw new McpHttpError("授权已过期或无效，需要重新授权", 401);
  }
  if (response.status === 429) {
    const retryAfter = response.headers.get("retry-after");
    throw new McpHttpError(`请求过于频繁，请${retryAfter ? ` ${retryAfter} 秒后` : "稍后"}再试`, 429, retryAfter);
  }
  if (!response.ok) {
    throw new McpHttpError(`MCP 服务响应异常（HTTP ${response.status}）：${text.slice(0, 180)}`, response.status);
  }
  if (response.status === 202 || !text.trim()) {
    return { payload: {}, sessionId: nextSessionId };
  }
  const payload = parseMcpResponseBody(text, response.headers.get("content-type"));
  if (payload.error && typeof payload.error === "object") {
    const err = payload.error as { message?: unknown; code?: unknown };
    throw new McpHttpError(
      typeof err.message === "string" ? err.message : `MCP 调用错误 (${String(err.code ?? "unknown")})`,
      response.status,
    );
  }
  return { payload, sessionId: nextSessionId };
}

function authHeadersForRecord(provider: QuestionBankProviderId, record: StoredQuestionBankRecord): Record<string, string> {
  const config = QUESTION_BANK_PROVIDERS[provider];
  if (record.authMode === "api_key" && record.apiKey) {
    return { [config.apiKeyHeader ?? "X-Api-Key"]: record.apiKey };
  }
  if (record.accessToken) {
    return { Authorization: `Bearer ${record.accessToken}` };
  }
  throw new Error(`${config.shortName} 尚未完成连接授权`);
}

async function ensureFreshRecord(
  dataRoot: string,
  provider: QuestionBankProviderId,
  options: { forceRefresh?: boolean; fetchImpl?: FetchLike; signal?: AbortSignal } = {},
): Promise<StoredQuestionBankRecord> {
  const stored = readStoredQuestionBanks(dataRoot).providers[provider];
  if (!stored) {
    throw new Error(`${QUESTION_BANK_PROVIDERS[provider].shortName} 尚未连接，请先在「设置 → 应用连接」完成授权。`);
  }
  if (stored.authMode === "api_key") return stored;
  const expiresMs = stored.expiresAt ? Date.parse(stored.expiresAt) : Number.NaN;
  const expiringSoon = Number.isFinite(expiresMs) && expiresMs - Date.now() < 120_000;
  if (!options.forceRefresh && !expiringSoon) return stored;
  if (!stored.refreshToken || !stored.tokenEndpoint || !stored.clientId) {
    if (options.forceRefresh) {
      throw new Error(`${QUESTION_BANK_PROVIDERS[provider].shortName} 授权已失效，请重新扫码或登录授权。`);
    }
    return stored;
  }
  const refreshed = await refreshOAuthAccessToken({
    tokenEndpoint: stored.tokenEndpoint,
    clientId: stored.clientId,
    refreshToken: stored.refreshToken,
    fetchImpl: options.fetchImpl,
    signal: options.signal,
  });
  const updated: StoredQuestionBankRecord = {
    ...stored,
    accessToken: refreshed.accessToken,
    refreshToken: refreshed.refreshToken ?? stored.refreshToken,
    expiresAt: refreshed.expiresAt,
    scope: refreshed.scope ?? stored.scope,
    updatedAt: new Date().toISOString(),
    lastError: null,
  };
  updateStoredProvider(dataRoot, provider, updated);
  return updated;
}

async function runWithMcpSession<T>(
  mcpUrl: string,
  headers: Record<string, string>,
  operation: (sessionId: string | null) => Promise<T>,
  options: { fetchImpl?: FetchLike; signal?: AbortSignal } = {},
): Promise<T> {
  const init = await mcpJsonRpcRequest({
    mcpUrl,
    headers,
    body: {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "EduPi", version: "1.0.0" },
      },
    },
    fetchImpl: options.fetchImpl,
    signal: options.signal,
  });
  // Best-effort notifications/initialized (some stateless MCP servers return 202 or ignore it).
  await mcpJsonRpcRequest({
    mcpUrl,
    headers,
    sessionId: init.sessionId,
    body: { jsonrpc: "2.0", method: "notifications/initialized", params: {} },
    fetchImpl: options.fetchImpl,
    signal: options.signal,
  }).catch(() => {});
  return operation(init.sessionId);
}

export async function listQuestionBankTools(
  dataRoot: string,
  provider: QuestionBankProviderId,
  options: { fetchImpl?: FetchLike; signal?: AbortSignal; mcpUrlOverride?: string } = {},
): Promise<QuestionBankToolSummary[]> {
  const mcpUrl = options.mcpUrlOverride ?? QUESTION_BANK_PROVIDERS[provider].mcpUrl;
  const executeWithRecord = async (record: StoredQuestionBankRecord) => {
    const headers = authHeadersForRecord(provider, record);
    return runWithMcpSession(
      mcpUrl,
      headers,
      async (sessionId) => {
        const res = await mcpJsonRpcRequest({
          mcpUrl,
          headers,
          sessionId,
          body: { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
          fetchImpl: options.fetchImpl,
          signal: options.signal,
        });
        const result = (res.payload.result ?? {}) as { tools?: unknown };
        const rawTools = Array.isArray(result.tools) ? result.tools : [];
        return rawTools
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
          .map((item) => ({
            name: typeof item.name === "string" ? item.name : "",
            description: typeof item.description === "string" ? item.description : "",
            ...(item.inputSchema && typeof item.inputSchema === "object" ? { inputSchema: item.inputSchema as Record<string, unknown> } : {}),
          }))
          .filter((item) => Boolean(item.name));
      },
      options,
    );
  };

  let record = await ensureFreshRecord(dataRoot, provider, options);
  try {
    const tools = await executeWithRecord(record);
    updateStoredProvider(dataRoot, provider, {
      ...record,
      tools,
      lastTestedAt: new Date().toISOString(),
      lastError: null,
      updatedAt: new Date().toISOString(),
    });
    return tools;
  } catch (error) {
    if (error instanceof McpHttpError && error.status === 401 && record.authMode === "oauth" && record.refreshToken) {
      record = await ensureFreshRecord(dataRoot, provider, { ...options, forceRefresh: true });
      const tools = await executeWithRecord(record);
      updateStoredProvider(dataRoot, provider, {
        ...record,
        tools,
        lastTestedAt: new Date().toISOString(),
        lastError: null,
        updatedAt: new Date().toISOString(),
      });
      return tools;
    }
    // 429 rate-limit must never clear or invalidate tokens.
    if (!(error instanceof McpHttpError && error.status === 429)) {
      updateStoredProvider(dataRoot, provider, {
        ...record,
        lastError: error instanceof Error ? error.message : String(error),
        updatedAt: new Date().toISOString(),
      });
    }
    throw error;
  }
}

export async function callQuestionBankTool(
  dataRoot: string,
  provider: QuestionBankProviderId,
  toolName: string,
  args: Record<string, unknown>,
  options: { fetchImpl?: FetchLike; signal?: AbortSignal; mcpUrlOverride?: string } = {},
): Promise<{ text: string; raw: unknown; isError: boolean }> {
  const mcpUrl = options.mcpUrlOverride ?? QUESTION_BANK_PROVIDERS[provider].mcpUrl;
  const invoke = async (record: StoredQuestionBankRecord) => {
    const headers = authHeadersForRecord(provider, record);
    return runWithMcpSession(
      mcpUrl,
      headers,
      async (sessionId) => {
        const res = await mcpJsonRpcRequest({
          mcpUrl,
          headers,
          sessionId,
          body: {
            jsonrpc: "2.0",
            id: 3,
            method: "tools/call",
            params: { name: toolName, arguments: args },
          },
          fetchImpl: options.fetchImpl,
          signal: options.signal,
        });
        const result = (res.payload.result ?? {}) as { content?: unknown; isError?: unknown };
        const blocks = Array.isArray(result.content) ? result.content : [];
        const textParts = blocks
          .filter((block): block is Record<string, unknown> => Boolean(block && typeof block === "object"))
          .map((block) => (typeof block.text === "string" ? block.text : JSON.stringify(block)));
        return {
          text: textParts.join("\n\n") || JSON.stringify(result),
          raw: result,
          isError: result.isError === true,
        };
      },
      options,
    );
  };

  let record = await ensureFreshRecord(dataRoot, provider, options);
  try {
    return await invoke(record);
  } catch (error) {
    if (error instanceof McpHttpError && error.status === 401 && record.authMode === "oauth" && record.refreshToken) {
      record = await ensureFreshRecord(dataRoot, provider, { ...options, forceRefresh: true });
      return invoke(record);
    }
    throw error;
  }
}

export async function saveQuestionBankApiKey(
  dataRoot: string,
  provider: QuestionBankProviderId,
  apiKey: string,
  options: { fetchImpl?: FetchLike; signal?: AbortSignal; mcpUrlOverride?: string } = {},
): Promise<PublicQuestionBankStatus> {
  const config = QUESTION_BANK_PROVIDERS[provider];
  if (!config.supportsApiKey) {
    throw new Error(`${config.shortName} 仅支持 OAuth 登录授权，不支持 API Key`);
  }
  const trimmed = apiKey.trim();
  if (!trimmed || trimmed.length > 512) throw new Error("请输入有效的 MCP 密钥");
  const now = new Date().toISOString();
  const previous = readStoredQuestionBanks(dataRoot).providers[provider] ?? null;
  updateStoredProvider(dataRoot, provider, {
    provider,
    authMode: "api_key",
    apiKey: trimmed,
    connectedAt: now,
    updatedAt: now,
    lastTestedAt: null,
    lastError: null,
    tools: [],
  });
  try {
    await listQuestionBankTools(dataRoot, provider, options);
    return getQuestionBankStatus(dataRoot, provider);
  } catch (error) {
    updateStoredProvider(dataRoot, provider, previous);
    throw error;
  }
}

function closeFlow(flow: ActiveOAuthFlow): void {
  if (flow.timer) {
    clearTimeout(flow.timer);
    flow.timer = null;
  }
  if (flow.server) {
    try { flow.server.close(); } catch { /* ignore */ }
    flow.server = null;
  }
}

function callbackHtml(ok: boolean, providerName: string, message: string): string {
  const safeName = providerName.replace(/[<>&"]/g, "");
  const safeMsg = message.replace(/[<>&"]/g, "");
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${ok ? "授权成功" : "授权未完成"} - EduPi</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f8fa;color:#111827;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif}
    main{max-width:420px;margin:20px;padding:28px 26px;border-radius:16px;background:#fff;border:1px solid #e5e7eb;box-shadow:0 12px 32px rgba(15,23,42,.08);text-align:center}
    .dot{display:inline-grid;width:44px;height:44px;place-items:center;border-radius:50%;margin-bottom:14px;font-size:20px;background:${ok ? "#eaf6f0" : "#ffedf0"};color:${ok ? "#177a55" : "#b83f4c"}}
    h1{margin:0 0 8px;font-size:18px;font-weight:600}
    p{margin:0;color:#6b7280;font-size:14px;line-height:1.55}
  </style>
</head>
<body>
  <main>
    <div class="dot">${ok ? "✓" : "!"}</div>
    <h1>${ok ? `${safeName} 已连接到 EduPi` : `${safeName} 授权未完成`}</h1>
    <p>${safeMsg}</p>
  </main>
</body>
</html>`;
}

export async function startQuestionBankOAuthFlow(
  dataRoot: string,
  provider: QuestionBankProviderId,
  options: { fetchImpl?: FetchLike; signal?: AbortSignal; mcpUrlOverride?: string; authServerOverride?: string } = {},
): Promise<NonNullable<PublicQuestionBankStatus["pendingFlow"]>> {
  const registry = activeFlowRegistry();
  const key = flowRegistryKey(dataRoot, provider);
  const existing = registry.get(key);
  if (existing) closeFlow(existing);

  const config = QUESTION_BANK_PROVIDERS[provider];
  const metadata = await discoverOAuthMetadata(provider, options);

  const server = http.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("无法启动本地授权回调监听端口");
  }
  const redirectUri = `http://127.0.0.1:${address.port}/oauth/callback`;
  let registered: { clientId: string; scope?: string };
  try {
    registered = await registerDynamicOAuthClient(metadata, redirectUri, {
      clientName: "EduPi",
      fetchImpl: options.fetchImpl,
      signal: options.signal,
    });
  } catch (error) {
    server.close();
    throw error;
  }

  const { codeVerifier, codeChallenge } = createPkcePair();
  const state = crypto.randomBytes(18).toString("base64url");
  const scope = config.defaultScopes ?? registered.scope;
  const authorizeUrl = buildAuthorizeUrl({
    metadata,
    clientId: registered.clientId,
    redirectUri,
    state,
    codeChallenge,
    scope,
  });
  const qrDataUrl = await QRCode.toDataURL(authorizeUrl, { errorCorrectionLevel: "M", margin: 2, width: 400 });
  const flowId = crypto.randomUUID();
  const startedAt = new Date().toISOString();

  const flow: ActiveOAuthFlow = {
    flowId,
    provider,
    state,
    codeVerifier,
    clientId: registered.clientId,
    redirectUri,
    tokenEndpoint: metadata.tokenEndpoint,
    authorizeUrl,
    qrDataUrl,
    startedAt,
    status: "waiting",
    error: null,
    server,
    timer: null,
  };

  flow.timer = setTimeout(() => {
    if (flow.status === "waiting") {
      flow.status = "error";
      flow.error = "授权已超时，请重新点击连接";
    }
    closeFlow(flow);
  }, FLOW_TTL_MS);

  server.on("request", (req, res) => {
    const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${address.port}`);
    if (reqUrl.pathname !== "/oauth/callback" && reqUrl.pathname !== "/callback") {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    const returnedState = reqUrl.searchParams.get("state");
    const returnedError = reqUrl.searchParams.get("error");
    const returnedCode = reqUrl.searchParams.get("code");
    if (returnedError) {
      flow.status = "error";
      flow.error = reqUrl.searchParams.get("error_description") || returnedError;
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(callbackHtml(false, config.shortName, flow.error));
      closeFlow(flow);
      return;
    }
    if (!returnedCode || returnedState !== flow.state) {
      flow.status = "error";
      flow.error = "授权回调校验失败（state 不匹配或缺少授权码）";
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(callbackHtml(false, config.shortName, flow.error));
      closeFlow(flow);
      return;
    }
    flow.status = "exchanging";
    void exchangeAuthorizationCode({
      tokenEndpoint: flow.tokenEndpoint,
      clientId: flow.clientId,
      code: returnedCode,
      redirectUri: flow.redirectUri,
      codeVerifier: flow.codeVerifier,
      fetchImpl: options.fetchImpl,
    })
      .then(async (token) => {
        const now = new Date().toISOString();
        updateStoredProvider(dataRoot, provider, {
          provider,
          authMode: "oauth",
          clientId: flow.clientId,
          redirectUri: flow.redirectUri,
          tokenEndpoint: flow.tokenEndpoint,
          accessToken: token.accessToken,
          refreshToken: token.refreshToken,
          expiresAt: token.expiresAt,
          scope: token.scope,
          connectedAt: now,
          updatedAt: now,
          lastTestedAt: null,
          lastError: null,
          tools: [],
        });
        await listQuestionBankTools(dataRoot, provider, options).catch(() => []);
        flow.status = "connected";
        flow.error = null;
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(callbackHtml(true, config.shortName, "现在可以关闭此浏览器标签，回到 EduPi 直接搜题和组卷。"));
      })
      .catch((cause) => {
        flow.status = "error";
        flow.error = cause instanceof Error ? cause.message : String(cause);
        res.writeHead(500, { "Content-Type": "text/html; charset=utf-8" });
        res.end(callbackHtml(false, config.shortName, flow.error));
      })
      .finally(() => {
        closeFlow(flow);
      });
  });

  registry.set(key, flow);
  return {
    flowId: flow.flowId,
    status: flow.status,
    authorizeUrl: flow.authorizeUrl,
    qrDataUrl: flow.qrDataUrl,
    callbackUrl: flow.redirectUri,
    startedAt: flow.startedAt,
    error: flow.error,
  };
}

export function disconnectQuestionBank(dataRoot: string, provider: QuestionBankProviderId): void {
  const key = flowRegistryKey(dataRoot, provider);
  const existing = activeFlowRegistry().get(key);
  if (existing) {
    closeFlow(existing);
    activeFlowRegistry().delete(key);
  }
  updateStoredProvider(dataRoot, provider, null);
}

export function getQuestionBankStatus(dataRoot: string, provider: QuestionBankProviderId): PublicQuestionBankStatus {
  const config = QUESTION_BANK_PROVIDERS[provider];
  const record = readStoredQuestionBanks(dataRoot).providers[provider] ?? null;
  const flow = activeFlowRegistry().get(flowRegistryKey(dataRoot, provider)) ?? null;
  const connected = Boolean(
    record && ((record.authMode === "api_key" && record.apiKey) || (record.authMode === "oauth" && record.accessToken)),
  );
  return {
    id: config.id,
    name: config.name,
    shortName: config.shortName,
    tagline: config.tagline,
    note: config.note,
    supportsApiKey: config.supportsApiKey,
    connected,
    authMode: record?.authMode ?? null,
    expiresAt: record?.expiresAt ?? null,
    connectedAt: record?.connectedAt ?? null,
    lastTestedAt: record?.lastTestedAt ?? null,
    lastError: record?.lastError ?? null,
    toolCount: record?.tools?.length ?? 0,
    tools: (record?.tools ?? []).map((tool) => ({ name: tool.name, description: tool.description })),
    pendingFlow: flow && !connected
      ? {
          flowId: flow.flowId,
          status: flow.status,
          authorizeUrl: flow.authorizeUrl,
          qrDataUrl: flow.qrDataUrl,
          callbackUrl: flow.redirectUri,
          startedAt: flow.startedAt,
          error: flow.error,
        }
      : null,
  };
}

export function listQuestionBankStatuses(dataRoot: string): PublicQuestionBankStatus[] {
  return QUESTION_BANK_PROVIDER_IDS.map((provider) => getQuestionBankStatus(dataRoot, provider));
}
