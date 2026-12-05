// Direct Device-Side (Mainland-IP) OAuth 2.1 + PKCE S256 + MCP probe helper
// Used automatically when the overseas Cloud server hits a Chinese site's CDN region_block
// (e.g. www.21cnjy.com / mcp.21cnjy.com), letting the teacher's iPhone complete DCR, token exchange,
// and API-key verification directly from Mainland China IP and then persist safely to WorkClaw.

import type { QuestionBankProviderId } from '@/api';

const DIRECT_REDIRECT_URI = 'http://127.0.0.1:38421/oauth/callback';
const MCP_PROTOCOL_VERSION = '2025-03-26';

const DIRECT_ENDPOINTS: Record<
  QuestionBankProviderId,
  {
    authServer: string;
    mcpUrl: string;
    defaultScope?: string;
    apiKeyHeader?: string;
  }
> = {
  jyeoo: {
    authServer: 'https://api.jyeoo.com',
    mcpUrl: 'https://api.jyeoo.com/mcp',
    defaultScope: 'mcp:tools offline_access',
  },
  '21cnjy': {
    authServer: 'https://www.21cnjy.com',
    mcpUrl: 'https://mcp.21cnjy.com/mcp',
    apiKeyHeader: 'X-Api-Key',
  },
};

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triple >> 18) & 63];
    out += BASE64_ALPHABET[(triple >> 12) & 63];
    if (i + 1 < bytes.length) out += BASE64_ALPHABET[(triple >> 6) & 63];
    if (i + 2 < bytes.length) out += BASE64_ALPHABET[triple & 63];
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_');
}

function randomBytes(length: number): Uint8Array {
  const arr = new Uint8Array(length);
  const g = globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } };
  if (g.crypto?.getRandomValues) {
    g.crypto.getRandomValues(arr);
    return arr;
  }
  for (let i = 0; i < length; i += 1) {
    arr[i] = Math.floor(Math.random() * 256);
  }
  return arr;
}

// Pure-JS SHA-256 (FIPS 180-4) so PKCE S256 works reliably on Hermes / iOS without extra native modules.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Ascii(input: string): Uint8Array {
  const bytes = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i += 1) bytes[i] = input.charCodeAt(i) & 0xff;
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const msg = new Uint8Array(paddedLen);
  msg.set(bytes);
  msg[bytes.length] = 0x80;
  const view = new DataView(msg.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((val, idx) => outView.setUint32(idx * 4, val, false));
  return out;
}

export interface DirectOAuthSession {
  provider: QuestionBankProviderId;
  authorizeUrl: string;
  redirectUri: string;
  state: string;
  codeVerifier: string;
  clientId: string;
  tokenEndpoint: string;
}

export async function startDirectOAuthFromDevice(
  provider: QuestionBankProviderId,
): Promise<DirectOAuthSession> {
  const cfg = DIRECT_ENDPOINTS[provider];
  let authEndpoint = `${cfg.authServer}/oauth/authorize`;
  let tokenEndpoint = `${cfg.authServer}/oauth/token`;
  let registerEndpoint = `${cfg.authServer}/oauth/register`;

  try {
    const metaResp = await fetch(`${cfg.authServer}/.well-known/oauth-authorization-server`, {
      headers: { Accept: 'application/json' },
    });
    if (metaResp.ok) {
      const meta = (await metaResp.json()) as Record<string, unknown>;
      if (typeof meta.authorization_endpoint === 'string') authEndpoint = meta.authorization_endpoint;
      if (typeof meta.token_endpoint === 'string') tokenEndpoint = meta.token_endpoint;
      if (typeof meta.registration_endpoint === 'string') registerEndpoint = meta.registration_endpoint;
    }
  } catch {
    // Fall back to canonical endpoints
  }

  const regResp = await fetch(registerEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_name: 'EduPi Mobile',
      redirect_uris: [DIRECT_REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  const regText = await regResp.text();
  if (!regResp.ok) {
    throw new Error(`本机动态注册客户端失败（HTTP ${regResp.status}）：${regText.slice(0, 120)}`);
  }
  const regJson = JSON.parse(regText) as { client_id?: string; scope?: string };
  if (!regJson.client_id) {
    throw new Error('动态注册未返回 client_id');
  }

  const codeVerifier = bytesToBase64Url(randomBytes(32));
  const codeChallenge = bytesToBase64Url(sha256Ascii(codeVerifier));
  const state = bytesToBase64Url(randomBytes(18));
  const scope = cfg.defaultScope ?? regJson.scope;

  const url = new URL(authEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', regJson.client_id);
  url.searchParams.set('redirect_uri', DIRECT_REDIRECT_URI);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (scope) url.searchParams.set('scope', scope);

  return {
    provider,
    authorizeUrl: url.toString(),
    redirectUri: DIRECT_REDIRECT_URI,
    state,
    codeVerifier,
    clientId: regJson.client_id,
    tokenEndpoint,
  };
}

function parseMcpBody(text: string, contentType: string | null): Record<string, unknown> {
  const trimmed = text.trim();
  if (!trimmed) return {};
  if ((contentType || '').toLowerCase().includes('text/event-stream') || trimmed.startsWith('event:') || trimmed.startsWith('data:')) {
    let last: Record<string, unknown> = {};
    for (const block of trimmed.split(/\r?\n\r?\n/)) {
      const lines = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .filter((l) => l && l !== '[DONE]');
      if (lines.length === 0) continue;
      try {
        const parsed = JSON.parse(lines.join('\n'));
        if (parsed && typeof parsed === 'object') last = parsed as Record<string, unknown>;
      } catch {
        // ignore
      }
    }
    return last;
  }
  return JSON.parse(trimmed) as Record<string, unknown>;
}

export interface DirectMcpToolSummary {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

const ALLOWED_DEVICE_MCP_URLS = new Set<string>([
  'https://mcp.21cnjy.com/mcp',
  'https://api.jyeoo.com/mcp',
]);

const ALLOWED_OAUTH_TOKEN_ORIGINS = new Set<string>([
  'https://www.21cnjy.com',
  'https://mcp.21cnjy.com',
  'https://api.jyeoo.com',
]);

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 24_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if ((err instanceof Error && err.name === 'AbortError') || /abort|timed?\s*out/i.test(msg)) {
      throw new Error(`本机连接题库 MCP 超时（超过 ${Math.round(timeoutMs / 1000)} 秒）`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function probeMcpToolsDirectFromDevice(
  provider: QuestionBankProviderId,
  authHeaders: Record<string, string>,
): Promise<DirectMcpToolSummary[]> {
  const cfg = DIRECT_ENDPOINTS[provider];
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': MCP_PROTOCOL_VERSION,
    ...authHeaders,
  };
  const initResp = await fetchWithTimeout(cfg.mcpUrl, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'EduPi Mobile', version: '1.0.0' },
      },
    }),
  });
  if (!initResp.ok) {
    const errText = await initResp.text();
    throw new Error(`连接题库 MCP 失败（HTTP ${initResp.status}）：${errText.slice(0, 120)}`);
  }
  const sessionId = initResp.headers.get('mcp-session-id');
  const sessHeaders = sessionId ? { ...baseHeaders, 'Mcp-Session-Id': sessionId } : baseHeaders;
  await fetchWithTimeout(
    cfg.mcpUrl,
    {
      method: 'POST',
      headers: sessHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    },
    8_000,
  ).catch(() => {});

  const listResp = await fetchWithTimeout(cfg.mcpUrl, {
    method: 'POST',
    headers: sessHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
  });
  const listText = await listResp.text();
  if (!listResp.ok) {
    throw new Error(`获取工具目录失败（HTTP ${listResp.status}）：${listText.slice(0, 120)}`);
  }
  const payload = parseMcpBody(listText, listResp.headers.get('content-type'));
  const result = (payload.result && typeof payload.result === 'object' ? payload.result : {}) as {
    tools?: { name?: string; description?: string; inputSchema?: Record<string, unknown> }[];
  };
  if (sessionId) {
    void fetch(cfg.mcpUrl, { method: 'DELETE', headers: sessHeaders }).catch(() => {});
  }
  return (Array.isArray(result.tools) ? result.tools : [])
    .filter((t) => t && typeof t.name === 'string')
    .map((t) => ({
      name: String(t.name),
      description: typeof t.description === 'string' ? t.description : '',
      ...(t.inputSchema && typeof t.inputSchema === 'object' && !Array.isArray(t.inputSchema)
        ? { inputSchema: t.inputSchema }
        : {}),
    }));
}

export async function refreshDirectOAuthFromDevice(params: {
  tokenEndpoint: string;
  clientId: string;
  refreshToken: string;
}): Promise<{
  access_token: string;
  refresh_token?: string;
  expires_at: string | null;
  scope: string | null;
}> {
  let tokenOrigin = '';
  try {
    tokenOrigin = new URL(params.tokenEndpoint).origin;
  } catch {
    tokenOrigin = '';
  }
  if (!ALLOWED_OAUTH_TOKEN_ORIGINS.has(tokenOrigin)) {
    throw new Error('拒绝访问未在白名单内的 OAuth 刷新地址');
  }
  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: params.clientId,
    refresh_token: params.refreshToken,
  });
  const resp = await fetchWithTimeout(
    params.tokenEndpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
    },
    15_000,
  );
  const raw = await resp.text();
  if (!resp.ok) {
    throw new Error(`本机刷新题库授权失败（HTTP ${resp.status}）：${raw.slice(0, 120)}`);
  }
  const parsed = JSON.parse(raw) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!parsed.access_token) {
    throw new Error('刷新授权未返回 access_token');
  }
  const expiresAt =
    typeof parsed.expires_in === 'number' && Number.isFinite(parsed.expires_in)
      ? new Date(Date.now() + parsed.expires_in * 1000).toISOString()
      : null;
  return {
    access_token: parsed.access_token.trim(),
    refresh_token: parsed.refresh_token?.trim() || params.refreshToken,
    expires_at: expiresAt,
    scope: parsed.scope ?? null,
  };
}

export async function executeDeviceMcpRequestDirect(req: {
  provider: QuestionBankProviderId;
  mcp_url: string;
  mcp_method: 'tools/list' | 'tools/call';
  tool_name: string | null;
  tool_args: Record<string, unknown>;
  auth_headers: Record<string, string>;
  oauth_refresh?: {
    client_id: string;
    token_endpoint: string;
    refresh_token: string;
    redirect_uri: string;
  } | null;
}): Promise<{
  responseJson: Record<string, unknown>;
  refreshedOAuth: {
    access_token: string;
    refresh_token?: string;
    expires_at: string | null;
    scope: string | null;
  } | null;
}> {
  const mcpUrl = DIRECT_ENDPOINTS[req.provider]?.mcpUrl || req.mcp_url;
  if (!ALLOWED_DEVICE_MCP_URLS.has(mcpUrl)) {
    throw new Error('拒绝访问未在白名单内的题库 MCP 地址');
  }

  const runOnce = async (authHeaders: Record<string, string>): Promise<Record<string, unknown>> => {
    if (req.mcp_method === 'tools/list') {
      const tools = await probeMcpToolsDirectFromDevice(req.provider, authHeaders);
      return { tools };
    }
    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': MCP_PROTOCOL_VERSION,
      ...authHeaders,
    };
    const initResp = await fetchWithTimeout(
      mcpUrl,
      {
        method: 'POST',
        headers: baseHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: MCP_PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: 'EduPi Mobile', version: '1.0.0' },
          },
        }),
      },
      18_000,
    );
    if (!initResp.ok) {
      const errText = await initResp.text();
      const err = new Error(`本机连接题库 MCP 失败（HTTP ${initResp.status}）：${errText.slice(0, 140)}`);
      (err as Error & { httpStatus?: number }).httpStatus = initResp.status;
      throw err;
    }
    const sessionId = initResp.headers.get('mcp-session-id');
    const sessHeaders = sessionId ? { ...baseHeaders, 'Mcp-Session-Id': sessionId } : baseHeaders;
    await fetchWithTimeout(
      mcpUrl,
      {
        method: 'POST',
        headers: sessHeaders,
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      },
      6_000,
    ).catch(() => {});

    try {
      const callResp = await fetchWithTimeout(
        mcpUrl,
        {
          method: 'POST',
          headers: sessHeaders,
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: {
              name: req.tool_name || '',
              arguments: req.tool_args || {},
            },
          }),
        },
        26_000,
      );
      const callText = await callResp.text();
      if (!callResp.ok) {
        const err = new Error(`题库工具执行失败（HTTP ${callResp.status}）：${callText.slice(0, 160)}`);
        (err as Error & { httpStatus?: number }).httpStatus = callResp.status;
        throw err;
      }
      const payload = parseMcpBody(callText, callResp.headers.get('content-type'));
      if (payload.error && typeof payload.error === 'object') {
        const errObj = payload.error as { message?: string; code?: number };
        throw new Error(errObj.message || `MCP 错误 (${errObj.code ?? 'unknown'})`);
      }
      return { result: payload.result ?? {} };
    } finally {
      if (sessionId) {
        void fetch(mcpUrl, { method: 'DELETE', headers: sessHeaders }).catch(() => {});
      }
    }
  };

  try {
    const responseJson = await runOnce(req.auth_headers);
    return { responseJson, refreshedOAuth: null };
  } catch (err) {
    const status = (err as Error & { httpStatus?: number })?.httpStatus;
    if (status === 401 && req.oauth_refresh?.refresh_token && req.oauth_refresh?.client_id) {
      const refreshed = await refreshDirectOAuthFromDevice({
        tokenEndpoint: req.oauth_refresh.token_endpoint,
        clientId: req.oauth_refresh.client_id,
        refreshToken: req.oauth_refresh.refresh_token,
      });
      const responseJson = await runOnce({ Authorization: `Bearer ${refreshed.access_token}` });
      return { responseJson, refreshedOAuth: refreshed };
    }
    throw err;
  }
}

export async function exchangeDirectOAuthFromDevice(
  session: DirectOAuthSession,
  code: string,
): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresAt: string | null;
  scope: string | null;
  tools: DirectMcpToolSummary[];
}> {
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: session.clientId,
    code,
    redirect_uri: session.redirectUri,
    code_verifier: session.codeVerifier,
  });
  const tokenResp = await fetch(session.tokenEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });
  const tokenText = await tokenResp.text();
  if (!tokenResp.ok) {
    throw new Error(`换取授权令牌失败（HTTP ${tokenResp.status}）：${tokenText.slice(0, 140)}`);
  }
  const tokenJson = JSON.parse(tokenText) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!tokenJson.access_token) {
    throw new Error('授权服务器未返回 access_token');
  }
  const expiresAt = typeof tokenJson.expires_in === 'number' && Number.isFinite(tokenJson.expires_in)
    ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
    : null;
  let tools: { name: string; description: string }[] = [];
  try {
    tools = await probeMcpToolsDirectFromDevice(session.provider, {
      Authorization: `Bearer ${tokenJson.access_token}`,
    });
  } catch {
    // Allow token save even if initial tool discovery times out
  }
  return {
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    expiresAt,
    scope: tokenJson.scope ?? null,
    tools,
  };
}
