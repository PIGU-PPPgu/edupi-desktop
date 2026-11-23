import {
  ApiError,
  handleOptions,
  json,
  readJson,
  requestId,
  requireWorkspaceAdmin,
  respondError,
} from "../_shared/http.ts";

function text(value: unknown, max = 240): string | null {
  return typeof value === "string" && value.trim() && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
    ? value.trim()
    : null;
}

function longText(value: unknown, max = 64_000): string | null {
  return typeof value === "string" && value.length <= max ? value : null;
}

async function getRuntimeSummary(
  adminDb: Awaited<ReturnType<typeof requireWorkspaceAdmin>>["adminDb"],
  workspaceId: string,
) {
  const cutoff = new Date(Date.now() - 90_000).toISOString();
  const { data } = await adminDb
    .from("chat_runtimes")
    .select("runtime_id,kind,label,status,last_heartbeat_at")
    .eq("workspace_id", workspaceId)
    .in("status", ["online", "busy"])
    .gte("last_heartbeat_at", cutoff)
    .order("last_heartbeat_at", { ascending: false });

  const runtimes = Array.isArray(data) ? data : [];
  const desktop = runtimes.find((r) => r.kind === "desktop") || null;
  const cloud = runtimes.find((r) => r.kind === "cloud") || null;
  return {
    desktop_online: Boolean(desktop),
    cloud_online: Boolean(cloud),
    active_runner_kind: desktop ? "desktop" : cloud ? "cloud" : null,
    active_runner_label: desktop ? String(desktop.label || "EduPi 桌面端") : cloud ? String(cloud.label || "云端待命") : null,
    runtimes,
  };
}

async function handleGet(request: Request): Promise<Response> {
  const context = await requireWorkspaceAdmin(request);
  const params = new URL(request.url).searchParams;
  const sessionId = text(params.get("session_id"), 160);
  const taskId = text(params.get("task_id"), 160);

  const runtime = await getRuntimeSummary(context.adminDb, context.workspaceId);

  if (sessionId) {
    const { data: session, error: sErr } = await context.adminDb
      .from("chat_sessions")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", sessionId)
      .is("deleted_at", null)
      .maybeSingle();
    if (sErr) throw new ApiError(503, "chat_unavailable", "对话读取失败");
    const { data: messages, error: mErr } = await context.adminDb
      .from("chat_messages")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", sessionId)
      .order("seq", { ascending: true })
      .limit(200);
    if (mErr) throw new ApiError(503, "chat_unavailable", "消息读取失败");
    return json({
      ok: true,
      session: session || null,
      messages: messages || [],
      runtime,
      external_send: false,
    });
  }

  if (taskId) {
    const { data: session } = await context.adminDb
      .from("chat_sessions")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .eq("linked_task_id", taskId)
      .is("deleted_at", null)
      .maybeSingle();
    let messages: unknown[] = [];
    if (session?.session_id) {
      const { data: msgs } = await context.adminDb
        .from("chat_messages")
        .select("*")
        .eq("workspace_id", context.workspaceId)
        .eq("session_id", session.session_id)
        .order("seq", { ascending: true })
        .limit(200);
      messages = msgs || [];
    }
    return json({
      ok: true,
      session: session || null,
      messages,
      runtime,
      external_send: false,
    });
  }

  const { data: sessions, error } = await context.adminDb
    .from("chat_sessions")
    .select("*")
    .eq("workspace_id", context.workspaceId)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) throw new ApiError(503, "chat_unavailable", "对话列表读取失败");
  return json({
    ok: true,
    sessions: sessions || [],
    runtime,
    external_send: false,
  });
}

async function handlePost(request: Request): Promise<Response> {
  const body = await readJson(request, 256 * 1024);
  const context = await requireWorkspaceAdmin(request);
  const action = text(body.action, 48);
  const reqId = requestId(request, body);

  if (action === "send_message") {
    const content = text(body.content, 16_000);
    if (!content) throw new ApiError(400, "invalid_request", "消息内容不能为空");
    const sessionId = body.session_id ? text(body.session_id, 160) : null;
    const linkedTaskId = body.linked_task_id ? text(body.linked_task_id, 160) : null;
    const title = body.title ? text(body.title, 120) : null;

    const { data, error } = await context.adminDb.rpc("enqueue_mobile_chat_turn", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_session_id: sessionId,
      p_content: content,
      p_request_id: reqId,
      p_linked_task_id: linkedTaskId,
      p_title: title,
    });
    if (error) {
      throw new ApiError(503, "chat_unavailable", "发送消息失败，请稍后重试");
    }
    const runtime = await getRuntimeSummary(context.adminDb, context.workspaceId);
    return json({
      ...(data && typeof data === "object" ? data as Record<string, unknown> : { ok: true }),
      runtime,
      external_send: false,
    });
  }

  if (action === "cancel_turn") {
    const messageId = text(body.message_id, 160);
    if (!messageId) throw new ApiError(400, "invalid_request", "缺少 message_id");
    const { data: msg } = await context.adminDb
      .from("chat_messages")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("message_id", messageId)
      .in("status", ["queued", "streaming"])
      .select("session_id,message_id,status")
      .maybeSingle();
    if (msg?.session_id) {
      await context.adminDb
        .from("chat_sessions")
        .update({ status: "idle", updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("session_id", msg.session_id);
    }
    return json({ ok: true, cancelled: Boolean(msg), message: msg || null, external_send: false });
  }

  if (action === "runtime_heartbeat") {
    const runtimeId = text(body.runtime_id, 160);
    const kind = body.kind === "desktop" || body.kind === "cloud" ? body.kind : null;
    const label = text(body.label, 120) || (kind === "desktop" ? "EduPi 桌面端" : "云端执行器");
    const status = body.status === "online" || body.status === "busy" || body.status === "offline" ? body.status : "online";
    if (!runtimeId || !kind) throw new ApiError(400, "invalid_request", "runtime 参数无效");

    const nowIso = new Date().toISOString();
    const { error } = await context.adminDb
      .from("chat_runtimes")
      .upsert(
        {
          workspace_id: context.workspaceId,
          runtime_id: runtimeId,
          kind,
          label,
          status,
          capabilities: body.capabilities && typeof body.capabilities === "object" ? body.capabilities : {},
          last_heartbeat_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,runtime_id" },
      );
    if (error) throw new ApiError(503, "chat_unavailable", "Runtime 心跳上报失败");
    return json({ ok: true, runtime_id: runtimeId, kind, status, heartbeat_at: nowIso, external_send: false });
  }

  if (action === "runtime_claim") {
    const runtimeId = text(body.runtime_id, 160);
    const kind = body.kind === "desktop" || body.kind === "cloud" ? body.kind : null;
    if (!runtimeId || !kind) throw new ApiError(400, "invalid_request", "runtime 参数无效");

    const { data, error } = await context.adminDb.rpc("claim_mobile_chat_turn", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_runtime_id: runtimeId,
      p_runner_kind: kind,
    });
    if (error) throw new ApiError(503, "chat_unavailable", "任务认领失败");
    return json({
      ...(data && typeof data === "object" ? data as Record<string, unknown> : { ok: true }),
      external_send: false,
    });
  }

  if (action === "runtime_stream") {
    const messageId = text(body.message_id, 160);
    const runtimeId = text(body.runtime_id, 160);
    const status = body.status === "streaming" || body.status === "completed" || body.status === "error"
      ? body.status
      : null;
    const content = longText(body.content, 64_000);
    if (!messageId || !runtimeId || !status || content === null) {
      throw new ApiError(400, "invalid_request", "流式回写参数无效");
    }
    const nowIso = new Date().toISOString();
    const toolName = body.tool_name ? text(body.tool_name, 120) : null;
    const toolStatus = body.tool_status ? text(body.tool_status, 120) : null;
    const errorMessage = body.error_message ? text(body.error_message, 1000) : null;

    const { data: updated, error } = await context.adminDb
      .from("chat_messages")
      .update({
        content,
        status,
        tool_name: toolName,
        tool_status: toolStatus,
        error_message: errorMessage,
        updated_at: nowIso,
      })
      .eq("workspace_id", context.workspaceId)
      .eq("message_id", messageId)
      .eq("runner_id", runtimeId)
      .neq("status", "cancelled")
      .select("session_id,message_id,status")
      .maybeSingle();

    if (error) throw new ApiError(503, "chat_unavailable", "流式更新失败");
    if (updated?.session_id && (status === "completed" || status === "error")) {
      await context.adminDb
        .from("chat_sessions")
        .update({
          status: "idle",
          last_message_preview: content.trim().slice(0, 120) || undefined,
          updated_at: nowIso,
        })
        .eq("workspace_id", context.workspaceId)
        .eq("session_id", updated.session_id);
    }
    return json({ ok: true, updated: Boolean(updated), message: updated || null, external_send: false });
  }

  if (action === "register_push_token") {
    const deviceToken = text(body.device_token, 512);
    const platform = body.platform === "ios" || body.platform === "android" ? body.platform : null;
    const tokenType = body.token_type === "expo" || body.token_type === "apns" || body.token_type === "fcm"
      ? body.token_type
      : "expo";
    if (!deviceToken || !platform) throw new ApiError(400, "invalid_request", "推送令牌参数无效");
    const nowIso = new Date().toISOString();
    const { error } = await context.adminDb
      .from("mobile_push_tokens")
      .upsert(
        {
          workspace_id: context.workspaceId,
          account_id: context.user.id,
          device_token: deviceToken,
          platform,
          token_type: tokenType,
          enabled: body.enabled !== false,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,account_id,device_token" },
      );
    if (error) throw new ApiError(503, "push_unavailable", "推送令牌保存失败");
    return json({ ok: true, registered: true, updated_at: nowIso, external_send: false });
  }

  if (action === "schedule_reminder") {
    const title = text(body.title, 200);
    const bodyText = text(body.body, 500);
    const dedupeKey = text(body.dedupe_key, 200);
    if (!title || !bodyText || !dedupeKey) throw new ApiError(400, "invalid_request", "提醒参数无效");
    const reminderId = `rem-${crypto.randomUUID()}`;
    const { data, error } = await context.adminDb
      .from("reminder_notifications")
      .upsert(
        {
          workspace_id: context.workspaceId,
          reminder_id: reminderId,
          task_id: body.task_id ? text(body.task_id, 160) : null,
          session_id: body.session_id ? text(body.session_id, 160) : null,
          title,
          body: bodyText,
          due_at: body.due_at ? text(body.due_at, 64) : null,
          dedupe_key: dedupeKey,
        },
        { onConflict: "workspace_id,dedupe_key", ignoreDuplicates: true },
      )
      .select("*")
      .maybeSingle();
    if (error) throw new ApiError(503, "reminder_unavailable", "提醒创建失败");
    return json({
      ok: true,
      deduplicated: !data,
      reminder: data || null,
      external_send: false,
    });
  }

  throw new ApiError(400, "invalid_request", "不支持的对话操作");
}

Deno.serve(async (request) => {
  const options = handleOptions(request);
  if (options) return options;
  try {
    if (request.method === "GET") return await handleGet(request);
    if (request.method === "POST") return await handlePost(request);
    return json({ error: "method_not_allowed", code: "method_not_allowed" }, 405);
  } catch (error) {
    return respondError(error);
  }
});
