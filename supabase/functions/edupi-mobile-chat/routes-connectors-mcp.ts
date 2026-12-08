/**
 * M85-C: Domain route module — MCP Servers & China IM / Ecosystem Connectors.
 * Extracted verbatim from edupi-mobile-chat/index.ts with zero HTTP/auth/CORS drift.
 */

import { ApiError, json, type requireWorkspaceAdmin } from "../_shared/http.ts";
import {
  getConnectorSpec,
  sanitizeConnectorForClient,
  sendConnectorMessage,
  testChinaConnector,
} from "./connectors.ts";
import { decryptCredentialRecord, encryptCredentialRecord } from "./crypto-quota.ts";
import type { WorkspaceMcpServerRow } from "./harness.ts";
import { discoverRemoteMcpTools, validateRemoteMcpUrl } from "./mcp.ts";

type WorkspaceContext = Awaited<ReturnType<typeof requireWorkspaceAdmin>>;

export interface ConnectorsMcpRouteDeps {
  text: (value: unknown, max?: number) => string | null;
  longText: (value: unknown, max?: number) => string | null;
  sanitizeMcpServerForClient: (row: WorkspaceMcpServerRow) => unknown;
}

export async function handleConnectorsMcpPost(
  action: string | null,
  body: Record<string, unknown>,
  context: WorkspaceContext,
  deps: ConnectorsMcpRouteDeps,
): Promise<Response | null> {
  const { text, longText, sanitizeMcpServerForClient } = deps;

  if (action === "upsert_mcp_server") {
    const name = text(body.name, 80);
    const transport = body.transport === "stdio_desktop_only" ? "stdio_desktop_only" : "http";
    const rawUrl = typeof body.url === "string" && body.url.trim() ? body.url.trim() : null;
    if (!name) throw new ApiError(400, "invalid_request", "MCP 服务名称不能为空");
    let validatedUrl: string | null = null;
    if (transport === "http") {
      if (!rawUrl) throw new ApiError(400, "invalid_request", "远程 HTTP MCP 必须提供 HTTPS URL");
      try {
        validatedUrl = validateRemoteMcpUrl(rawUrl);
      } catch (err) {
        throw new ApiError(400, "invalid_mcp_url", err instanceof Error ? err.message : "URL 无效");
      }
    }
    const serverId = text(body.server_id, 120) || `mcp-${crypto.randomUUID().slice(0, 12)}`;
    const source = body.source === "preset" || body.source === "desktop_sync" ? body.source : "custom";

    const { data: existing } = await context.adminDb
      .from("workspace_mcp_servers")
      .select("headers_json,cached_tools")
      .eq("workspace_id", context.workspaceId)
      .eq("server_id", serverId)
      .maybeSingle();

    let headersJson: Record<string, string> = await decryptCredentialRecord(
      existing?.headers_json && typeof existing.headers_json === "object"
        ? (existing.headers_json as Record<string, string>)
        : {},
    );
    if (body.bearer_token && typeof body.bearer_token === "string" && body.bearer_token.trim()) {
      headersJson = { ...headersJson, Authorization: `Bearer ${body.bearer_token.trim()}` };
    } else if (body.clear_headers === true) {
      headersJson = {};
    }

    let discoveredTools = Array.isArray(existing?.cached_tools) ? existing.cached_tools : [];
    let lastError: string | null = null;
    let lastSyncedAt: string | null = null;

    if (transport === "http" && validatedUrl && body.discover !== false) {
      try {
        discoveredTools = await discoverRemoteMcpTools(validatedUrl, headersJson);
        lastSyncedAt = new Date().toISOString();
      } catch (err) {
        lastError = err instanceof Error ? err.message.slice(0, 300) : "MCP 工具探测失败";
      }
    }

    const { data, error } = await context.adminDb
      .from("workspace_mcp_servers")
      .upsert(
        {
          workspace_id: context.workspaceId,
          server_id: serverId,
          name,
          transport,
          url: validatedUrl,
          headers_json: await encryptCredentialRecord(headersJson, "headers"),
          enabled: body.enabled !== false,
          cached_tools: discoveredTools,
          last_error: lastError,
          last_synced_at: lastSyncedAt,
          source,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,server_id" },
      )
      .select("server_id,name,transport,url,headers_json,enabled,cached_tools,last_error,last_synced_at,source")
      .maybeSingle();
    if (error || !data) throw new ApiError(503, "mcp_unavailable", "保存 MCP 服务失败");
    return json({
      ok: true,
      server: sanitizeMcpServerForClient(data as WorkspaceMcpServerRow),
      external_send: false,
    });
  }

  if (action === "discover_mcp_tools") {
    const serverId = text(body.server_id, 120);
    if (!serverId) throw new ApiError(400, "invalid_request", "缺少 server_id");
    const { data: srv } = await context.adminDb
      .from("workspace_mcp_servers")
      .select("server_id,name,transport,url,headers_json,enabled,cached_tools,last_error,last_synced_at,source")
      .eq("workspace_id", context.workspaceId)
      .eq("server_id", serverId)
      .maybeSingle();
    if (!srv || srv.transport !== "http" || !srv.url) {
      throw new ApiError(400, "invalid_request", "该服务不支持云端远程探测（仅 HTTP MCP 支持）");
    }
    try {
      const plainHeaders = await decryptCredentialRecord(
        (srv.headers_json || {}) as Record<string, string>,
      );
      const tools = await discoverRemoteMcpTools(srv.url, plainHeaders);
      const nowIso = new Date().toISOString();
      const { data: updated } = await context.adminDb
        .from("workspace_mcp_servers")
        .update({ cached_tools: tools, last_error: null, last_synced_at: nowIso, updated_at: nowIso })
        .eq("workspace_id", context.workspaceId)
        .eq("server_id", serverId)
        .select("server_id,name,transport,url,headers_json,enabled,cached_tools,last_error,last_synced_at,source")
        .maybeSingle();
      return json({
        ok: true,
        tool_count: tools.length,
        server: updated ? sanitizeMcpServerForClient(updated as WorkspaceMcpServerRow) : null,
        external_send: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 300) : "探测失败";
      await context.adminDb
        .from("workspace_mcp_servers")
        .update({ last_error: msg, updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("server_id", serverId);
      throw new ApiError(502, "mcp_discover_failed", msg);
    }
  }

  if (action === "toggle_mcp_server") {
    const serverId = text(body.server_id, 120);
    if (!serverId) throw new ApiError(400, "invalid_request", "缺少 server_id");
    const enabled = body.enabled === true;
    const { error } = await context.adminDb
      .from("workspace_mcp_servers")
      .update({ enabled, updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("server_id", serverId);
    if (error) throw new ApiError(503, "mcp_unavailable", "切换 MCP 状态失败");
    return json({ ok: true, server_id: serverId, enabled, external_send: false });
  }

  if (action === "delete_mcp_server") {
    const serverId = text(body.server_id, 120);
    if (!serverId) throw new ApiError(400, "invalid_request", "缺少 server_id");
    const { error } = await context.adminDb
      .from("workspace_mcp_servers")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("server_id", serverId);
    if (error) throw new ApiError(503, "mcp_unavailable", "删除 MCP 服务失败");
    return json({ ok: true, server_id: serverId, deleted: true, external_send: false });
  }

  if (action === "upsert_connector") {
    const connectorId = text(body.connector_id, 80);
    const spec = connectorId ? getConnectorSpec(connectorId) : undefined;
    if (!connectorId || !spec) {
      throw new ApiError(400, "invalid_request", "不支持的连接器类型");
    }
    const incomingCreds =
      body.credentials && typeof body.credentials === "object"
        ? (body.credentials as Record<string, unknown>)
        : {};

    const { data: existing } = await context.adminDb
      .from("workspace_connectors")
      .select("credentials_json,meta_json,last_status,last_error,last_tested_at")
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", connectorId)
      .maybeSingle();

    const prevCreds: Record<string, string> = await decryptCredentialRecord(
      existing?.credentials_json && typeof existing.credentials_json === "object"
        ? (existing.credentials_json as Record<string, string>)
        : {},
    );
    const mergedCreds: Record<string, string> = { ...prevCreds };

    for (const field of spec.fields) {
      const val = incomingCreds[field.key];
      if (typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed.length > 0) {
          mergedCreds[field.key] = trimmed;
        } else if (!field.secret) {
          delete mergedCreds[field.key];
        }
      }
    }

    for (const field of spec.fields) {
      if (field.required && !mergedCreds[field.key]) {
        throw new ApiError(400, "invalid_request", `请填写必填项：${field.label}`);
      }
    }

    let lastStatus = "saved";
    let lastError: string | null = null;
    let lastTestedAt: string | null = existing?.last_tested_at ?? null;
    let metaJson: Record<string, unknown> =
      existing?.meta_json && typeof existing.meta_json === "object"
        ? (existing.meta_json as Record<string, unknown>)
        : {};

    // Mirror MCP-bridge connectors (WPS / DingTalk MCP / WeCom MCP) directly into workspace_mcp_servers!
    if (spec.mcp_bridge) {
      const rawUrl = (mergedCreds.mcpUrl || "").trim();
      let validatedUrl: string;
      try {
        validatedUrl = validateRemoteMcpUrl(rawUrl);
      } catch (err) {
        throw new ApiError(400, "invalid_mcp_url", err instanceof Error ? err.message : "MCP URL 无效");
      }
      const headersJson: Record<string, string> = {};
      if (mergedCreds.token) {
        headersJson.Authorization = `Bearer ${mergedCreds.token}`;
      }
      let discoveredTools: Array<Record<string, unknown>> = [];
      try {
        discoveredTools = (await discoverRemoteMcpTools(validatedUrl, headersJson)) as unknown as Array<
          Record<string, unknown>
        >;
        lastStatus = "ok";
        lastTestedAt = new Date().toISOString();
        metaJson = { ...metaJson, tool_count: discoveredTools.length };
      } catch (err) {
        lastStatus = "error";
        lastError = err instanceof Error ? err.message.slice(0, 260) : "MCP 工具探测失败";
        lastTestedAt = new Date().toISOString();
      }
      await context.adminDb.from("workspace_mcp_servers").upsert(
        {
          workspace_id: context.workspaceId,
          server_id: `connector-${connectorId}`,
          name: spec.name,
          transport: "http",
          url: validatedUrl,
          headers_json: await encryptCredentialRecord(headersJson, "headers"),
          enabled: body.enabled !== false,
          cached_tools: discoveredTools,
          last_error: lastError,
          last_synced_at: lastTestedAt,
          source: "preset",
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,server_id" },
      );
    } else if (body.test !== false) {
      try {
        const testRes = await testChinaConnector(connectorId, mergedCreds, {
          sendTestMessage: body.send_test_message === true,
        });
        lastStatus = "ok";
        lastError = null;
        lastTestedAt = new Date().toISOString();
        metaJson = { ...metaJson, ...(testRes.meta || {}), summary: testRes.summary };
      } catch (err) {
        lastStatus = "error";
        lastError = err instanceof Error ? err.message.slice(0, 260) : "连接校验失败";
        lastTestedAt = new Date().toISOString();
      }
    }

    const { data: savedRow, error } = await context.adminDb
      .from("workspace_connectors")
      .upsert(
        {
          workspace_id: context.workspaceId,
          connector_id: connectorId,
          display_name: spec.name,
          category: spec.category,
          enabled: body.enabled !== false,
          credentials_json: await encryptCredentialRecord(mergedCreds, "credentials"),
          meta_json: metaJson,
          last_status: lastStatus,
          last_error: lastError,
          last_tested_at: lastTestedAt,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,connector_id" },
      )
      .select(
        "connector_id,display_name,category,enabled,credentials_json,meta_json,last_status,last_error,last_tested_at,updated_at",
      )
      .maybeSingle();

    if (error || !savedRow) {
      throw new ApiError(503, "connector_unavailable", "保存连接器配置失败");
    }
    return json({
      ok: true,
      connector: sanitizeConnectorForClient(spec, {
        ...savedRow,
        credentials_json: mergedCreds,
      }),
      test_summary: typeof metaJson.summary === "string" ? metaJson.summary : null,
      external_send: body.send_test_message === true,
    });
  }

  if (action === "test_connector") {
    const connectorId = text(body.connector_id, 80);
    const spec = connectorId ? getConnectorSpec(connectorId) : undefined;
    if (!connectorId || !spec) throw new ApiError(400, "invalid_request", "不支持的连接器");
    const { data: row } = await context.adminDb
      .from("workspace_connectors")
      .select(
        "connector_id,display_name,category,enabled,credentials_json,meta_json,last_status,last_error,last_tested_at,updated_at",
      )
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", connectorId)
      .maybeSingle();
    if (!row) throw new ApiError(404, "not_found", "请先保存该连接器的凭证配置");

    const creds = await decryptCredentialRecord(
      (row.credentials_json || {}) as Record<string, string>,
    );
    try {
      let summary = "连接测试成功";
      let nextMeta = (row.meta_json || {}) as Record<string, unknown>;
      if (spec.mcp_bridge) {
        const validatedUrl = validateRemoteMcpUrl(creds.mcpUrl || "");
        const headersJson: Record<string, string> = creds.token
          ? { Authorization: `Bearer ${creds.token}` }
          : {};
        const tools = await discoverRemoteMcpTools(validatedUrl, headersJson);
        summary = `MCP 连接正常，发现 ${tools.length} 个云端工具`;
        nextMeta = { ...nextMeta, tool_count: tools.length, summary };
        await context.adminDb
          .from("workspace_mcp_servers")
          .update({
            cached_tools: tools,
            last_error: null,
            last_synced_at: new Date().toISOString(),
          })
          .eq("workspace_id", context.workspaceId)
          .eq("server_id", `connector-${connectorId}`);
      } else {
        const res = await testChinaConnector(connectorId, creds, {
          sendTestMessage: body.send_test_message === true,
        });
        summary = res.summary;
        nextMeta = { ...nextMeta, ...(res.meta || {}), summary };
      }
      await context.adminDb
        .from("workspace_connectors")
        .update({
          last_status: "ok",
          last_error: null,
          last_tested_at: new Date().toISOString(),
          meta_json: nextMeta,
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("connector_id", connectorId);
      return json({
        ok: true,
        summary,
        external_send: body.send_test_message === true,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 260) : "连接测试失败";
      await context.adminDb
        .from("workspace_connectors")
        .update({
          last_status: "error",
          last_error: msg,
          last_tested_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("connector_id", connectorId);
      throw new ApiError(502, "connector_test_failed", msg);
    }
  }

  if (action === "toggle_connector") {
    const connectorId = text(body.connector_id, 80);
    const spec = connectorId ? getConnectorSpec(connectorId) : undefined;
    if (!connectorId || !spec) throw new ApiError(400, "invalid_request", "缺少 connector_id");
    const enabled = body.enabled === true;
    const { error } = await context.adminDb
      .from("workspace_connectors")
      .update({ enabled, updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", connectorId);
    if (error) throw new ApiError(503, "connector_unavailable", "切换连接器状态失败");
    if (spec.mcp_bridge) {
      await context.adminDb
        .from("workspace_mcp_servers")
        .update({ enabled, updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("server_id", `connector-${connectorId}`);
    }
    return json({ ok: true, connector_id: connectorId, enabled, external_send: false });
  }

  if (action === "delete_connector") {
    const connectorId = text(body.connector_id, 80);
    const spec = connectorId ? getConnectorSpec(connectorId) : undefined;
    if (!connectorId) throw new ApiError(400, "invalid_request", "缺少 connector_id");
    await context.adminDb
      .from("workspace_connectors")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", connectorId);
    if (spec?.mcp_bridge) {
      await context.adminDb
        .from("workspace_mcp_servers")
        .delete()
        .eq("workspace_id", context.workspaceId)
        .eq("server_id", `connector-${connectorId}`);
    }
    return json({ ok: true, connector_id: connectorId, deleted: true, external_send: false });
  }

  if (action === "execute_connector_action") {
    const connectorId = text(body.connector_id, 80);
    const spec = connectorId ? getConnectorSpec(connectorId) : undefined;
    if (!connectorId || !spec) throw new ApiError(400, "invalid_request", "不支持的连接器");
    const { data: row } = await context.adminDb
      .from("workspace_connectors")
      .select("credentials_json,enabled")
      .eq("workspace_id", context.workspaceId)
      .eq("connector_id", connectorId)
      .maybeSingle();
    if (!row || !row.enabled) {
      throw new ApiError(400, "connector_unconfigured", `请先在「中国生态连接器」中配置并启用「${spec.name}」`);
    }
    const title = text(body.title, 120) || undefined;
    const content = longText(body.content, 4000) || "";
    const repo = text(body.repo, 160) || undefined;
    try {
      const plainCreds = await decryptCredentialRecord(
        (row.credentials_json || {}) as Record<string, string>,
      );
      const result = await sendConnectorMessage(connectorId, plainCreds, {
        title,
        content,
        repo,
      });
      return json({ ...result, ok: true, external_send: true });
    } catch (err) {
      throw new ApiError(
        502,
        "connector_send_failed",
        err instanceof Error ? err.message.slice(0, 260) : "发送失败",
      );
    }
  }

  return null;
}
