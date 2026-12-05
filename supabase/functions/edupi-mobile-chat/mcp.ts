// Native Streamable-HTTP / JSON-RPC 2.0 Remote MCP Client for EduPi Cloud Harness
import { safePublicHttpsFetch, validateSafeExternalHttpsUrl } from "./security-guards.ts";

export interface McpToolSchema {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export function validateRemoteMcpUrl(rawUrl: string): string {
  return validateSafeExternalHttpsUrl(rawUrl, "云端远程 MCP 地址");
}

async function parseMcpResponse(response: Response): Promise<Record<string, unknown>> {
  const ct = (response.headers.get("content-type") || "").toLowerCase();
  const bodyText = await response.text();

  if (ct.includes("text/event-stream") || bodyText.trimStart().startsWith("event:") || bodyText.trimStart().startsWith("data:")) {
    const lines = bodyText.split(/\r?\n/u);
    let lastJson: Record<string, unknown> | null = null;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as Record<string, unknown>;
        if (parsed && typeof parsed === "object" && ("result" in parsed || "error" in parsed)) {
          lastJson = parsed;
        }
      } catch {
        // skip non-JSON SSE chunks
      }
    }
    if (lastJson) return lastJson;
    throw new Error("MCP SSE 响应中未找到有效 JSON-RPC 结果");
  }

  try {
    return JSON.parse(bodyText) as Record<string, unknown>;
  } catch {
    throw new Error(`MCP 响应无法解析 (HTTP ${response.status}): ${bodyText.slice(0, 140)}`);
  }
}

async function mcpRpcCall(
  url: string,
  headers: Record<string, string>,
  method: string,
  params: Record<string, unknown>,
  sessionId?: string | null,
): Promise<{ data: Record<string, unknown>; sessionId: string | null }> {
  const reqHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    ...headers,
  };
  if (sessionId) {
    reqHeaders["mcp-session-id"] = sessionId;
  }

  const response = await safePublicHttpsFetch(
    url,
    {
      method: "POST",
      headers: reqHeaders,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now() + Math.floor(Math.random() * 1000),
        method,
        params,
      }),
      signal: AbortSignal.timeout(20_000),
    },
    { label: "云端远程 MCP", maxRedirects: 3 },
  );

  const nextSession = response.headers.get("mcp-session-id") || sessionId || null;
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`MCP HTTP ${response.status}: ${text.slice(0, 160)}`);
  }

  const parsed = await parseMcpResponse(response);
  if (parsed.error && typeof parsed.error === "object") {
    const errObj = parsed.error as { message?: string; code?: number };
    throw new Error(`MCP Error ${errObj.code ?? ""}: ${errObj.message || "未知错误"}`);
  }
  return { data: parsed, sessionId: nextSession };
}

export async function discoverRemoteMcpTools(
  rawUrl: string,
  customHeaders: Record<string, string> = {},
): Promise<McpToolSchema[]> {
  const url = validateRemoteMcpUrl(rawUrl);
  const initRes = await mcpRpcCall(url, customHeaders, "initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "edupi-cloud-harness", version: "1.0.0" },
  });

  const listRes = await mcpRpcCall(url, customHeaders, "tools/list", {}, initRes.sessionId);
  const result = (listRes.data.result || {}) as { tools?: unknown[] };
  const rawTools = Array.isArray(result.tools) ? result.tools : [];
  const tools: McpToolSchema[] = [];

  for (const item of rawTools) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    if (!name) continue;
    tools.push({
      name,
      description: typeof obj.description === "string" ? obj.description.slice(0, 400) : "",
      inputSchema:
        obj.inputSchema && typeof obj.inputSchema === "object"
          ? (obj.inputSchema as Record<string, unknown>)
          : { type: "object", properties: {} },
    });
  }
  return tools;
}

export async function callRemoteMcpTool(
  rawUrl: string,
  customHeaders: Record<string, string>,
  toolName: string,
  toolArgs: Record<string, unknown>,
): Promise<string> {
  const url = validateRemoteMcpUrl(rawUrl);
  const initRes = await mcpRpcCall(url, customHeaders, "initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "edupi-cloud-harness", version: "1.0.0" },
  });

  const callRes = await mcpRpcCall(
    url,
    customHeaders,
    "tools/call",
    { name: toolName, arguments: toolArgs },
    initRes.sessionId,
  );
  const result = (callRes.data.result || {}) as {
    content?: Array<{ type?: string; text?: string }>;
    isError?: boolean;
  };
  if (Array.isArray(result.content) && result.content.length > 0) {
    const joined = result.content
      .map((c) => (typeof c?.text === "string" ? c.text : JSON.stringify(c)))
      .join("\n")
      .trim();
    return joined.slice(0, 8000);
  }
  return JSON.stringify(result).slice(0, 8000);
}
