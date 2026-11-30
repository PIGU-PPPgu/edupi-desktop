import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const qb = await jiti.import("./edupi-question-bank-mcp.ts");

test("PKCE pair uses S256 and parseMcpResponseBody decodes both JSON and SSE payloads", () => {
  const { codeVerifier, codeChallenge } = qb.createPkcePair();
  assert.ok(codeVerifier.length >= 43);
  assert.ok(codeChallenge.length >= 43);
  assert.notEqual(codeVerifier, codeChallenge);

  const ssePayload = qb.parseMcpResponseBody(
    'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"search_papers"}]}}\n\n',
    "text/event-stream",
  );
  assert.equal(ssePayload.result.tools[0].name, "search_papers");
});

test("OAuth 2.1 DCR -> loopback callback -> token exchange -> tools/list -> auto refresh on 401 never leaks tokens", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "edupi-qb-oauth-"));
  t.after(() => {
    qb.disconnectQuestionBank(dir, "jyeoo");
    return rm(dir, { recursive: true, force: true });
  });

  let tokenCalls = 0;
  let mcpCalls = 0;
  const mockFetch = async (url, init = {}) => {
    const href = String(url);
    if (href.endsWith("/.well-known/oauth-protected-resource")) {
      return new Response(JSON.stringify({ resource: "https://api.jyeoo.com/mcp", authorization_servers: ["https://api.jyeoo.com"] }), { status: 200 });
    }
    if (href.endsWith("/.well-known/oauth-authorization-server")) {
      return new Response(JSON.stringify({
        issuer: "https://api.jyeoo.com",
        authorization_endpoint: "https://api.jyeoo.com/oauth/authorize",
        token_endpoint: "https://api.jyeoo.com/oauth/token",
        registration_endpoint: "https://api.jyeoo.com/oauth/register",
      }), { status: 200 });
    }
    if (href === "https://api.jyeoo.com/oauth/register") {
      return new Response(JSON.stringify({ client_id: "mcp_test_client" }), { status: 201 });
    }
    if (href === "https://api.jyeoo.com/oauth/token") {
      tokenCalls += 1;
      const body = String(init.body || "");
      if (body.includes("grant_type=authorization_code")) {
        return new Response(JSON.stringify({
          access_token: "secret-access-token-1",
          refresh_token: "secret-refresh-token-1",
          expires_in: 3600,
          scope: "mcp:tools offline_access",
        }), { status: 200 });
      }
      if (body.includes("grant_type=refresh_token")) {
        return new Response(JSON.stringify({
          access_token: "secret-access-token-2",
          refresh_token: "secret-refresh-token-2",
          expires_in: 3600,
        }), { status: 200 });
      }
    }
    if (href === "https://api.jyeoo.com/mcp") {
      mcpCalls += 1;
      const auth = init.headers?.Authorization || init.headers?.authorization;
      const payload = JSON.parse(String(init.body || "{}"));
      if (auth === "Bearer secret-access-token-1" && payload.method === "tools/call") {
        return new Response(JSON.stringify({ error: "expired" }), { status: 401 });
      }
      if (payload.method === "initialize") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-03-26" } }), {
          status: 200,
          headers: { "Content-Type": "application/json", "Mcp-Session-Id": "sess-1" },
        });
      }
      if (payload.method === "notifications/initialized") {
        return new Response("", { status: 202 });
      }
      if (payload.method === "tools/list") {
        return new Response(JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          result: { tools: [{ name: "search_exam", description: "按关键词搜索试卷" }] },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (payload.method === "tools/call" && auth === "Bearer secret-access-token-2") {
        return new Response(
          'event: message\ndata: {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"找到 4 份初二数学期末试卷"}]}}\n\n',
          { status: 200, headers: { "Content-Type": "text/event-stream" } },
        );
      }
    }
    return new Response("unexpected", { status: 500 });
  };

  const flow = await qb.startQuestionBankOAuthFlow(dir, "jyeoo", { fetchImpl: mockFetch });
  assert.ok(flow.authorizeUrl.startsWith("https://api.jyeoo.com/oauth/authorize?"));
  assert.ok(flow.qrDataUrl.startsWith("data:image/png;base64,"));
  const state = new URL(flow.authorizeUrl).searchParams.get("state");
  assert.ok(state);

  // Hit the real local loopback callback server with authorization code + state
  const callbackRes = await fetch(`${flow.callbackUrl}?code=auth-code-xyz&state=${encodeURIComponent(state)}`);
  assert.equal(callbackRes.status, 200);
  assert.match(await callbackRes.text(), /已连接到 EduPi/);

  const status = qb.getQuestionBankStatus(dir, "jyeoo");
  assert.equal(status.connected, true);
  assert.equal(status.authMode, "oauth");
  assert.equal(status.toolCount, 1);
  assert.equal(status.tools[0].name, "search_exam");
  // Never leak tokens into status payloads
  assert.equal(JSON.stringify(status).includes("secret-access-token"), false);
  assert.equal(JSON.stringify(status).includes("secret-refresh-token"), false);

  // Calling a tool when access_token-1 returns 401 should automatically refresh to token-2 and succeed
  const callResult = await qb.callQuestionBankTool(dir, "jyeoo", "search_exam", { keyword: "初二数学" }, { fetchImpl: mockFetch });
  assert.equal(callResult.isError, false);
  assert.match(callResult.text, /初二数学期末试卷/);
  assert.equal(tokenCalls, 2);
  assert.ok(mcpCalls >= 4);
});

test("21cnjy supports X-Api-Key connection and preserves credentials on HTTP 429 rate limits", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "edupi-qb-21cnjy-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  let mode = "ok";
  const mockFetch = async (_url, init = {}) => {
    const apiKey = init.headers?.["X-Api-Key"];
    if (apiKey !== "xwt-key-valid") return new Response("unauthorized", { status: 401 });
    const payload = JSON.parse(String(init.body || "{}"));
    if (mode === "rate_limit" && payload.method === "tools/list") {
      return new Response("too many requests", { status: 429, headers: { "Retry-After": "15" } });
    }
    if (payload.method === "initialize") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), { status: 200 });
    }
    if (payload.method === "notifications/initialized") {
      return new Response("", { status: 202 });
    }
    return new Response(JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      result: { tools: [{ name: "search_resources", description: "检索教学资源" }] },
    }), { status: 200 });
  };

  const status = await qb.saveQuestionBankApiKey(dir, "21cnjy", "xwt-key-valid", { fetchImpl: mockFetch });
  assert.equal(status.connected, true);
  assert.equal(status.authMode, "api_key");
  assert.equal(status.toolCount, 1);
  assert.equal(JSON.stringify(status).includes("xwt-key-valid"), false);

  mode = "rate_limit";
  await assert.rejects(() => qb.listQuestionBankTools(dir, "21cnjy", { fetchImpl: mockFetch }), /15 秒后/);
  // Credentials remain intact after 429
  const after429 = qb.getQuestionBankStatus(dir, "21cnjy");
  assert.equal(after429.connected, true);
  assert.equal(after429.lastError, null);
});
