import {
  ApiError,
  handleOptions,
  json,
  readJson,
  requestId,
  requireWorkspaceAdmin,
  respondError,
} from "../_shared/http.ts";

type AdminDb = Awaited<ReturnType<typeof requireWorkspaceAdmin>>["adminDb"];

interface CloudLlmConfig {
  provider: string;
  baseUrl: string;
  modelId: string;
  apiKey: string;
  systemPromptExtra: string | null;
  source: "workspace" | "server_default";
}

function text(value: unknown, max = 240): string | null {
  return typeof value === "string" &&
      value.trim() &&
      value.length <= max &&
      !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
    ? value.trim()
    : null;
}

function longText(value: unknown, max = 64_000): string | null {
  return typeof value === "string" && value.length <= max ? value : null;
}

function maskKey(key: string | null | undefined): string | null {
  if (!key || key.length < 8) return key ? "****" : null;
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/u, "");
}

function getServerDefaultLlm(): CloudLlmConfig | null {
  const apiKey = Deno.env.get("EDUPI_CLOUD_LLM_API_KEY")?.trim() || "";
  if (!apiKey) return null;
  const provider = Deno.env.get("EDUPI_CLOUD_LLM_PROVIDER")?.trim() || "deepseek";
  const baseUrl = normalizeBaseUrl(
    Deno.env.get("EDUPI_CLOUD_LLM_BASE_URL")?.trim() || "https://api.deepseek.com",
  );
  const modelId = Deno.env.get("EDUPI_CLOUD_LLM_MODEL")?.trim() || "deepseek-flash";
  return {
    provider,
    baseUrl,
    modelId,
    apiKey,
    systemPromptExtra: null,
    source: "server_default",
  };
}

async function resolveCloudLlmConfig(
  adminDb: AdminDb,
  workspaceId: string,
): Promise<CloudLlmConfig | null> {
  const serverDefault = getServerDefaultLlm();
  const { data } = await adminDb
    .from("workspace_ai_settings")
    .select("provider,base_url,model_id,api_key,system_prompt_extra")
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  if (data) {
    const customKey = typeof data.api_key === "string" ? data.api_key.trim() : "";
    const provider = typeof data.provider === "string" && data.provider.trim()
      ? data.provider.trim()
      : serverDefault?.provider || "deepseek";
    const baseUrl = normalizeBaseUrl(
      typeof data.base_url === "string" && data.base_url.trim()
        ? data.base_url
        : serverDefault?.baseUrl || "https://api.deepseek.com",
    );
    const modelId = typeof data.model_id === "string" && data.model_id.trim()
      ? data.model_id.trim()
      : serverDefault?.modelId || "deepseek-flash";
    const extra = typeof data.system_prompt_extra === "string" && data.system_prompt_extra.trim()
      ? data.system_prompt_extra.trim()
      : null;

    if (customKey) {
      return {
        provider,
        baseUrl,
        modelId,
        apiKey: customKey,
        systemPromptExtra: extra,
        source: "workspace",
      };
    }
    if (serverDefault && provider === serverDefault.provider) {
      return {
        ...serverDefault,
        modelId,
        systemPromptExtra: extra,
      };
    }
  }
  return serverDefault;
}

async function getRuntimeSummary(adminDb: AdminDb, workspaceId: string) {
  const cutoff = new Date(Date.now() - 90_000).toISOString();
  const [{ data }, cloudCfg] = await Promise.all([
    adminDb
      .from("chat_runtimes")
      .select("runtime_id,kind,label,status,last_heartbeat_at")
      .eq("workspace_id", workspaceId)
      .in("status", ["online", "busy"])
      .gte("last_heartbeat_at", cutoff)
      .order("last_heartbeat_at", { ascending: false }),
    resolveCloudLlmConfig(adminDb, workspaceId),
  ]);

  const runtimes = Array.isArray(data) ? data : [];
  const desktop = runtimes.find((r) => r.kind === "desktop") || null;
  const cloudRuntime = runtimes.find((r) => r.kind === "cloud") || null;
  const cloudReady = Boolean(cloudRuntime || cloudCfg);
  const cloudLabel = cloudCfg
    ? `云端 AI (${cloudCfg.modelId})`
    : cloudRuntime
      ? String(cloudRuntime.label || "云端待命")
      : null;

  return {
    desktop_online: Boolean(desktop),
    cloud_online: cloudReady,
    active_runner_kind: desktop ? "desktop" : cloudReady ? "cloud" : null,
    active_runner_label: desktop ? String(desktop.label || "EduPi 桌面端") : cloudLabel,
    runtimes,
  };
}

function scheduleBackground(promise: Promise<void>) {
  const edgeRuntime = (globalThis as unknown as {
    EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void };
  }).EdgeRuntime;
  if (edgeRuntime && typeof edgeRuntime.waitUntil === "function") {
    edgeRuntime.waitUntil(promise);
  } else {
    void promise;
  }
}

async function buildWorkspaceSystemPrompt(
  adminDb: AdminDb,
  workspaceId: string,
  linkedTaskId: string | null,
  extraPrompt: string | null,
): Promise<string> {
  const [tasksRes, inputsRes, studentsRes, memoriesRes, eventsRes] = await Promise.all([
    adminDb
      .from("tasks")
      .select("task_id,title,stage,due_date,note")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(20),
    adminDb
      .from("education_inputs")
      .select("input_id,input_kind,payload")
      .eq("workspace_id", workspaceId)
      .in("input_kind", ["timetable", "calendar"])
      .is("deleted_at", null)
      .limit(40),
    adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("name", { ascending: true })
      .limit(120),
    adminDb
      .from("memories")
      .select("category,content")
      .eq("workspace_id", workspaceId)
      .eq("state", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(15),
    adminDb
      .from("student_events")
      .select("kind,summary,topic,observed_on,student_labels")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("observed_on", { ascending: false })
      .limit(10),
  ]);

  const tasks = Array.isArray(tasksRes.data) ? tasksRes.data : [];
  const inputs = Array.isArray(inputsRes.data) ? inputsRes.data : [];
  const students = Array.isArray(studentsRes.data) ? studentsRes.data : [];
  const memories = Array.isArray(memoriesRes.data) ? memoriesRes.data : [];
  const events = Array.isArray(eventsRes.data) ? eventsRes.data : [];

  const timetableLines: string[] = [];
  const calendarLines: string[] = [];
  for (const row of inputs) {
    const p = (row.payload || {}) as Record<string, unknown>;
    if (row.input_kind === "timetable") {
      timetableLines.push(
        `周${p.day_of_week ?? "?"} 第${p.period ?? "?"}节 ${p.subject || "课程"} ${p.class_name || ""} ${p.notes || ""}`.trim(),
      );
    } else if (row.input_kind === "calendar") {
      calendarLines.push(`${p.date || ""} ${p.name || ""} ${p.notes || ""}`.trim());
    }
  }

  const classMap = new Map<string, number>();
  const attentionStudents: string[] = [];
  for (const s of students) {
    const cls = String(s.class_name || "未分班");
    classMap.set(cls, (classMap.get(cls) || 0) + 1);
    const prof = (s.profile || {}) as Record<string, unknown>;
    const traits = Array.isArray(prof.traits) ? prof.traits.filter((t) => typeof t === "string") : [];
    if (traits.length > 0 && attentionStudents.length < 10) {
      attentionStudents.push(`${s.name}(${cls}): ${traits.slice(0, 2).join("；")}`);
    }
  }

  const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const linkedTask = linkedTaskId ? tasks.find((t) => t.task_id === linkedTaskId) : null;

  const lines: string[] = [
    "你是 EduPi 教师智能教学协作助手（云端模式）。请使用简洁、专业、可直接落地的中文 Markdown 回答教师问题。",
    `当前日期（北京时间）：${todayIso}`,
    "你可以调用工具实时查询具体学生档案、新建教学任务、记录学生观察、保存教学记忆。若教师要求记录/新建事项，请主动调用对应工具并在回复中确认已写入工作区。",
    "绝不虚构未出现在工作区数据中的学生成绩或观察记录；若需要某位学生的详细学情，先调用 lookup_student。",
    "",
    `## 工作区实时上下文`,
    `- 班级与人数：共 ${students.length} 名学生（${Array.from(classMap.entries()).map(([k, v]) => `${k} ${v}人`).join("、") || "暂无"}）`,
  ];

  if (linkedTask) {
    lines.push(
      `- 当前绑定任务：【${linkedTask.title}】状态=${linkedTask.stage} 截止=${linkedTask.due_date || "无"} 备注=${linkedTask.note || "无"}`,
    );
  }
  if (timetableLines.length > 0) {
    lines.push(`- 周课表（${timetableLines.length}节）：${timetableLines.slice(0, 10).join(" | ")}`);
  }
  if (tasks.length > 0) {
    lines.push(
      `- 近期任务（${tasks.length}项）：${tasks.slice(0, 8).map((t) => `[${t.stage}]${t.title}${t.due_date ? `(${t.due_date})` : ""}`).join("；")}`,
    );
  }
  if (calendarLines.length > 0) {
    lines.push(`- 校历节点：${calendarLines.slice(0, 8).join("；")}`);
  }
  if (memories.length > 0) {
    lines.push(`- 教师长期记忆：${memories.slice(0, 8).map((m) => `[${m.category}]${m.content}`).join("；")}`);
  }
  if (events.length > 0) {
    lines.push(
      `- 最近观察记录：${events.slice(0, 6).map((e) => `${e.observed_on || ""} ${Array.isArray(e.student_labels) ? e.student_labels.join("、") : ""}: ${e.summary}`).join("；")}`,
    );
  }
  if (attentionStudents.length > 0) {
    lines.push(`- 部分带特征标签学生：${attentionStudents.join(" | ")}`);
  }
  if (extraPrompt) {
    lines.push("", "## 教师附加指令", extraPrompt);
  }
  return lines.join("\n");
}

const CLOUD_TOOLS = [
  {
    type: "function",
    function: {
      name: "lookup_student",
      description: "按姓名或班级查询学生的完整档案、特征标签、成长轨迹、家校备注与近期观察记录。",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "学生姓名关键词或班级名称" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_task",
      description: "在工作区中新建一条教学任务，自动同步至手机端与桌面端。",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "任务标题" },
          due_date: { type: "string", description: "可选截止日期 YYYY-MM-DD" },
          note: { type: "string", description: "可选备注说明" },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "record_student_observation",
      description: "为指定学生记录一条真实的课堂学情观察或同伴互动记录。",
      parameters: {
        type: "object",
        properties: {
          student_name: { type: "string", description: "学生姓名" },
          kind: { type: "string", enum: ["learning", "interaction"], description: "学情或互动" },
          summary: { type: "string", description: "观察内容摘要" },
          topic: { type: "string", description: "可选主题关键词" },
        },
        required: ["student_name", "summary"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_teaching_memory",
      description: "保存一条长期教学记忆或班级偏好，供后续备课与对话参考。",
      parameters: {
        type: "object",
        properties: {
          category: { type: "string", description: "分类，如 teaching、class、preference" },
          content: { type: "string", description: "记忆内容" },
        },
        required: ["content"],
      },
    },
  },
];

async function executeCloudTool(
  adminDb: AdminDb,
  workspaceId: string,
  actorId: string,
  name: string,
  argsRaw: string,
): Promise<string> {
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(argsRaw || "{}") as Record<string, unknown>;
  } catch {
    return JSON.stringify({ ok: false, error: "参数 JSON 解析失败" });
  }

  if (name === "lookup_student") {
    const q = String(args.query || "").trim();
    if (!q) return JSON.stringify({ ok: false, error: "缺少查询关键词" });
    const { data } = await adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile,revision")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .or(`name.ilike.%${q}%,class_name.ilike.%${q}%`)
      .limit(8);
    const list = Array.isArray(data) ? data : [];
    const results = [];
    for (const s of list) {
      const { data: evs } = await adminDb
        .from("student_events")
        .select("kind,summary,topic,observed_on")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .contains("student_ids", [s.student_id])
        .order("observed_on", { ascending: false })
        .limit(5);
      results.push({
        student_id: s.student_id,
        name: s.name,
        class_name: s.class_name,
        profile: s.profile,
        recent_events: evs || [],
      });
    }
    return JSON.stringify({ ok: true, count: results.length, students: results });
  }

  if (name === "create_task") {
    const title = text(args.title, 200);
    if (!title) return JSON.stringify({ ok: false, error: "缺少任务标题" });
    const dueDate = typeof args.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.due_date.trim())
      ? args.due_date.trim()
      : null;
    const note = text(args.note, 2000);
    const taskId = `task-ai-${crypto.randomUUID().slice(0, 12)}`;
    const { error } = await adminDb.from("tasks").insert({
      workspace_id: workspaceId,
      task_id: taskId,
      title,
      due_date: dueDate,
      note,
      stage: "todo",
      status: "planned",
      revision: 1,
      task: { task_id: taskId, title, due_date: dueDate, note, stage: "todo", source: "cloud_ai" },
      external_send: false,
    });
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, task_id: taskId, title, due_date: dueDate });
  }

  if (name === "record_student_observation") {
    const studentName = text(args.student_name, 80);
    const summary = text(args.summary, 2000);
    const kind = args.kind === "interaction" ? "interaction" : "learning";
    const topic = text(args.topic, 120);
    if (!studentName || !summary) {
      return JSON.stringify({ ok: false, error: "缺少学生姓名或观察内容" });
    }
    const { data: matches } = await adminDb
      .from("student_profiles")
      .select("student_id,name,class_name")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .ilike("name", `%${studentName}%`)
      .limit(3);
    if (!matches || matches.length === 0) {
      return JSON.stringify({ ok: false, error: `未找到名为「${studentName}」的学生档案` });
    }
    if (matches.length > 1) {
      return JSON.stringify({
        ok: false,
        error: `匹配到多名学生（${matches.map((m) => `${m.name}(${m.class_name || ""})`).join("、")}），请指明具体姓名与班级`,
      });
    }
    const target = matches[0];
    const reqId = `cloud-ai-ev-${crypto.randomUUID().slice(0, 12)}`;
    const { data, error } = await adminDb.rpc("create_student_event", {
      target_workspace: workspaceId,
      actor_id: actorId,
      event_request: {
        action: "create_event",
        request_id: reqId,
        student_ids: [target.student_id],
        kind,
        summary,
        ...(topic ? { topic } : {}),
        ...(target.class_name ? { class_name: target.class_name } : {}),
      },
    });
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, student: target.name, record: data });
  }

  if (name === "save_teaching_memory") {
    const content = text(args.content, 2000);
    const category = text(args.category, 60) || "teaching";
    if (!content) return JSON.stringify({ ok: false, error: "缺少记忆内容" });
    const memoryId = `mem-ai-${crypto.randomUUID().slice(0, 12)}`;
    const { error } = await adminDb.from("memories").insert({
      workspace_id: workspaceId,
      memory_id: memoryId,
      category,
      content,
      state: "active",
      revision: 1,
      external_send: false,
    });
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, memory_id: memoryId, category, content });
  }

  return JSON.stringify({ ok: false, error: `未知工具: ${name}` });
}

async function isMessageCancelled(
  adminDb: AdminDb,
  workspaceId: string,
  messageId: string,
): Promise<boolean> {
  const { data } = await adminDb
    .from("chat_messages")
    .select("status")
    .eq("workspace_id", workspaceId)
    .eq("message_id", messageId)
    .maybeSingle();
  return data?.status === "cancelled";
}

async function runCloudTurn(params: {
  adminDb: AdminDb;
  workspaceId: string;
  actorId: string;
  sessionId: string;
  messageId: string;
  linkedTaskId: string | null;
  cfg: CloudLlmConfig;
}) {
  const { adminDb, workspaceId, actorId, sessionId, messageId, linkedTaskId, cfg } = params;
  const runnerId = `cloud-${cfg.provider}`;

  const flush = async (
    status: "streaming" | "completed" | "error",
    content: string,
    opts: { toolName?: string | null; toolStatus?: string | null; errorMessage?: string | null } = {},
  ) => {
    const nowIso = new Date().toISOString();
    await adminDb
      .from("chat_messages")
      .update({
        content,
        status,
        runner_kind: "cloud",
        runner_id: runnerId,
        tool_name: opts.toolName ?? null,
        tool_status: opts.toolStatus ?? null,
        error_message: opts.errorMessage ?? null,
        updated_at: nowIso,
      })
      .eq("workspace_id", workspaceId)
      .eq("message_id", messageId)
      .neq("status", "cancelled");

    if (status === "completed" || status === "error") {
      await adminDb
        .from("chat_sessions")
        .update({
          status: "idle",
          ...(content.trim() ? { last_message_preview: content.trim().slice(0, 120) } : {}),
          updated_at: nowIso,
        })
        .eq("workspace_id", workspaceId)
        .eq("session_id", sessionId);
    }
  };

  try {
    await flush("streaming", "");

    const [{ data: histRows }, systemPrompt] = await Promise.all([
      adminDb
        .from("chat_messages")
        .select("role,content,status")
        .eq("workspace_id", workspaceId)
        .eq("session_id", sessionId)
        .neq("message_id", messageId)
        .order("seq", { ascending: true })
        .limit(24),
      buildWorkspaceSystemPrompt(adminDb, workspaceId, linkedTaskId, cfg.systemPromptExtra),
    ]);

    const llmMessages: Array<Record<string, unknown>> = [
      { role: "system", content: systemPrompt },
    ];
    for (const row of Array.isArray(histRows) ? histRows : []) {
      if ((row.role === "user" || row.role === "assistant") && typeof row.content === "string" && row.content.trim()) {
        llmMessages.push({ role: row.role, content: row.content.trim() });
      }
    }

    const endpoint = `${cfg.baseUrl}/chat/completions`;
    let accumulated = "";

    // Up to 2 tool-calling rounds + final streamed answer
    for (let round = 0; round < 3; round += 1) {
      if (await isMessageCancelled(adminDb, workspaceId, messageId)) return;

      const allowTools = round < 2;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.modelId,
          messages: llmMessages,
          stream: true,
          temperature: 0.4,
          ...(allowTools ? { tools: CLOUD_TOOLS, tool_choice: "auto" } : {}),
        }),
        signal: AbortSignal.timeout(90_000),
      });

      if (!response.ok || !response.body) {
        const errText = await response.text().catch(() => "");
        throw new Error(`云端模型请求失败 (HTTP ${response.status})${errText ? `: ${errText.slice(0, 180)}` : ""}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let roundContent = "";
      let lastFlushAt = Date.now();
      const toolCallsByIndex = new Map<number, { id: string; name: string; arguments: string }>();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{
                delta?: {
                  content?: string | null;
                  tool_calls?: Array<{
                    index?: number;
                    id?: string;
                    function?: { name?: string; arguments?: string };
                  }>;
                };
              }>;
            };
            const delta = parsed.choices?.[0]?.delta;
            if (!delta) continue;
            if (typeof delta.content === "string" && delta.content.length > 0) {
              roundContent += delta.content;
              accumulated += delta.content;
              if (Date.now() - lastFlushAt >= 240) {
                lastFlushAt = Date.now();
                if (await isMessageCancelled(adminDb, workspaceId, messageId)) {
                  await reader.cancel().catch(() => {});
                  return;
                }
                await flush("streaming", accumulated);
              }
            }
            if (Array.isArray(delta.tool_calls)) {
              for (const tc of delta.tool_calls) {
                const idx = typeof tc.index === "number" ? tc.index : 0;
                const existing = toolCallsByIndex.get(idx) || {
                  id: tc.id || `call_${idx}_${Date.now()}`,
                  name: "",
                  arguments: "",
                };
                if (tc.id) existing.id = tc.id;
                if (tc.function?.name) existing.name += tc.function.name;
                if (tc.function?.arguments) existing.arguments += tc.function.arguments;
                toolCallsByIndex.set(idx, existing);
              }
            }
          } catch {
            // ignore malformed SSE chunk
          }
        }
      }

      const requestedTools = Array.from(toolCallsByIndex.values()).filter((t) => t.name);
      if (requestedTools.length === 0) {
        break;
      }

      // Append assistant tool_calls turn and execute each tool against EduPi Postgres
      llmMessages.push({
        role: "assistant",
        content: roundContent || null,
        tool_calls: requestedTools.map((t) => ({
          id: t.id,
          type: "function",
          function: { name: t.name, arguments: t.arguments || "{}" },
        })),
      });

      for (const tool of requestedTools) {
        await flush("streaming", accumulated, { toolName: tool.name, toolStatus: "running" });
        const resultStr = await executeCloudTool(
          adminDb,
          workspaceId,
          actorId,
          tool.name,
          tool.arguments,
        );
        llmMessages.push({
          role: "tool",
          tool_call_id: tool.id,
          content: resultStr,
        });
      }
      await flush("streaming", accumulated, { toolName: null, toolStatus: null });
    }

    if (await isMessageCancelled(adminDb, workspaceId, messageId)) return;
    await flush("completed", accumulated.trim() || "已完成处理，暂无额外补充内容。");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "云端 AI 生成失败，请稍后重试。";
    await flush("error", "", { errorMessage: msg.slice(0, 900) });
  }
}

async function handleGet(request: Request): Promise<Response> {
  const context = await requireWorkspaceAdmin(request);
  const params = new URL(request.url).searchParams;
  const mode = text(params.get("mode"), 40);
  const sessionId = text(params.get("session_id"), 160);
  const taskId = text(params.get("task_id"), 160);

  if (mode === "ai_config") {
    const serverDefault = getServerDefaultLlm();
    const { data } = await context.adminDb
      .from("workspace_ai_settings")
      .select("provider,base_url,model_id,api_key,system_prompt_extra,updated_at")
      .eq("workspace_id", context.workspaceId)
      .maybeSingle();
    const active = await resolveCloudLlmConfig(context.adminDb, context.workspaceId);
    return json({
      ok: true,
      config: {
        provider: data?.provider || serverDefault?.provider || "deepseek",
        base_url: data?.base_url || serverDefault?.baseUrl || "https://api.deepseek.com",
        model_id: data?.model_id || serverDefault?.modelId || "deepseek-flash",
        has_custom_key: Boolean(data?.api_key && String(data.api_key).trim()),
        key_masked: maskKey(data?.api_key ? String(data.api_key) : null),
        system_prompt_extra: data?.system_prompt_extra || "",
        updated_at: data?.updated_at || null,
        server_default_available: Boolean(serverDefault),
        server_default_label: serverDefault ? `${serverDefault.provider} / ${serverDefault.modelId}` : null,
        active_source: active?.source || null,
      },
      external_send: false,
    });
  }

  if (mode === "reminders") {
    const { data, error } = await context.adminDb
      .from("reminder_notifications")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new ApiError(503, "reminder_unavailable", "提醒列表读取失败");
    return json({
      ok: true,
      reminders: data || [],
      external_send: false,
    });
  }

  if (mode === "artifacts") {
    let query = context.adminDb
      .from("artifacts")
      .select("artifact_id,title,relative_path,task_id,session_id,origin,access,size_bytes,revision,artifact,updated_at")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(50);
    if (taskId) {
      query = query.eq("task_id", taskId);
    }
    const { data, error } = await query;
    if (error) throw new ApiError(503, "artifacts_unavailable", "教学产物读取失败");
    return json({
      ok: true,
      artifacts: data || [],
      external_send: false,
    });
  }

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
    .limit(60);
  if (error) throw new ApiError(503, "chat_unavailable", "对话列表读取失败");
  return json({
    ok: true,
    sessions: sessions || [],
    runtime,
    external_send: false,
  });
}

async function handlePost(request: Request): Promise<Response> {
  const body = await readJson(request, 512 * 1024);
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

    const payload = (data && typeof data === "object" ? data : { ok: true }) as Record<string, unknown>;
    const runtime = await getRuntimeSummary(context.adminDb, context.workspaceId);

    // Desktop-Online Priority: if Desktop is offline, execute immediately in Cloud AI!
    const assistantMsg = payload.assistant_message as { message_id?: string; session_id?: string; status?: string } | undefined;
    const sessionObj = payload.session as { session_id?: string; linked_task_id?: string | null } | undefined;
    if (!runtime.desktop_online && assistantMsg?.message_id && assistantMsg.status === "queued") {
      const cloudCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId);
      if (cloudCfg) {
        const targetSessionId = assistantMsg.session_id || sessionObj?.session_id || sessionId || "";
        // Mark streaming immediately before returning so client sees live cloud runner state
        await context.adminDb
          .from("chat_messages")
          .update({
            status: "streaming",
            runner_kind: "cloud",
            runner_id: `cloud-${cloudCfg.provider}`,
            updated_at: new Date().toISOString(),
          })
          .eq("workspace_id", context.workspaceId)
          .eq("message_id", assistantMsg.message_id)
          .eq("status", "queued");

        payload.assistant_message = {
          ...assistantMsg,
          status: "streaming",
          runner_kind: "cloud",
        };

        scheduleBackground(
          runCloudTurn({
            adminDb: context.adminDb,
            workspaceId: context.workspaceId,
            actorId: context.user.id,
            sessionId: targetSessionId,
            messageId: assistantMsg.message_id,
            linkedTaskId: sessionObj?.linked_task_id ?? linkedTaskId,
            cfg: cloudCfg,
          }),
        );
      }
    }

    return json({
      ...payload,
      runtime,
      external_send: false,
    });
  }

  if (action === "retry_turn") {
    const messageId = text(body.message_id, 160);
    if (!messageId) throw new ApiError(400, "invalid_request", "缺少 message_id");
    const { data: msg } = await context.adminDb
      .from("chat_messages")
      .select("message_id,session_id,status")
      .eq("workspace_id", context.workspaceId)
      .eq("message_id", messageId)
      .eq("role", "assistant")
      .maybeSingle();
    if (!msg) throw new ApiError(404, "not_found", "消息不存在");
    const cloudCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId);
    if (!cloudCfg) throw new ApiError(400, "cloud_ai_unconfigured", "尚未配置云端模型 API");
    const { data: sessionRow } = await context.adminDb
      .from("chat_sessions")
      .select("linked_task_id")
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", msg.session_id)
      .maybeSingle();

    await context.adminDb
      .from("chat_messages")
      .update({ status: "streaming", content: "", error_message: null, runner_kind: "cloud", updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("message_id", messageId);

    scheduleBackground(
      runCloudTurn({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        actorId: context.user.id,
        sessionId: msg.session_id,
        messageId,
        linkedTaskId: sessionRow?.linked_task_id || null,
        cfg: cloudCfg,
      }),
    );
    return json({ ok: true, retried: true, message_id: messageId, external_send: false });
  }

  if (action === "save_ai_config") {
    const provider = text(body.provider, 48) || "deepseek";
    const baseUrl = normalizeBaseUrl(text(body.base_url, 320) || "https://api.deepseek.com");
    const modelId = text(body.model_id, 120) || "deepseek-flash";
    const clearKey = body.clear_api_key === true;
    const newKey = typeof body.api_key === "string" && body.api_key.trim() ? body.api_key.trim() : null;
    const systemPromptExtra = typeof body.system_prompt_extra === "string"
      ? body.system_prompt_extra.trim().slice(0, 4000) || null
      : null;

    if (!/^https?:\/\//iu.test(baseUrl)) {
      throw new ApiError(400, "invalid_request", "API Base URL 必须以 http:// 或 https:// 开头");
    }

    const { data: existing } = await context.adminDb
      .from("workspace_ai_settings")
      .select("api_key")
      .eq("workspace_id", context.workspaceId)
      .maybeSingle();

    const finalKey = clearKey ? null : (newKey ?? existing?.api_key ?? null);
    const { error } = await context.adminDb
      .from("workspace_ai_settings")
      .upsert(
        {
          workspace_id: context.workspaceId,
          provider,
          base_url: baseUrl,
          model_id: modelId,
          api_key: finalKey,
          system_prompt_extra: systemPromptExtra,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id" },
      );
    if (error) throw new ApiError(503, "ai_config_unavailable", "模型配置保存失败");
    return json({
      ok: true,
      provider,
      base_url: baseUrl,
      model_id: modelId,
      has_custom_key: Boolean(finalKey),
      key_masked: maskKey(finalKey),
      external_send: false,
    });
  }

  if (action === "test_ai_config") {
    const cfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId);
    const baseUrl = normalizeBaseUrl(text(body.base_url, 320) || cfg?.baseUrl || "https://api.deepseek.com");
    const modelId = text(body.model_id, 120) || cfg?.modelId || "deepseek-flash";
    const apiKey = (typeof body.api_key === "string" && body.api_key.trim()) || cfg?.apiKey || "";
    if (!apiKey) throw new ApiError(400, "missing_api_key", "尚未配置 API Key");

    const started = Date.now();
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: "user", content: "请仅回复：OK" }],
        max_tokens: 16,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new ApiError(502, "llm_test_failed", `连通失败 (HTTP ${res.status}): ${errBody.slice(0, 160)}`);
    }
    const parsed = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return json({
      ok: true,
      model: modelId,
      latency_ms: latencyMs,
      reply_preview: (parsed.choices?.[0]?.message?.content || "OK").trim().slice(0, 80),
      external_send: false,
    });
  }

  if (action === "rename_session") {
    const sessionId = text(body.session_id, 160);
    const title = text(body.title, 120);
    if (!sessionId || !title) throw new ApiError(400, "invalid_request", "缺少会话或标题");
    const { error } = await context.adminDb
      .from("chat_sessions")
      .update({ title, updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", sessionId)
      .is("deleted_at", null);
    if (error) throw new ApiError(503, "chat_unavailable", "重命名失败");
    return json({ ok: true, session_id: sessionId, title, external_send: false });
  }

  if (action === "delete_session") {
    const sessionId = text(body.session_id, 160);
    if (!sessionId) throw new ApiError(400, "invalid_request", "缺少 session_id");
    const { error } = await context.adminDb
      .from("chat_sessions")
      .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("session_id", sessionId);
    if (error) throw new ApiError(503, "chat_unavailable", "删除对话失败");
    return json({ ok: true, session_id: sessionId, deleted: true, external_send: false });
  }

  if (action === "sync_desktop_session") {
    const desktopSessionId = text(body.desktop_session_id, 180);
    const title = text(body.title, 120) || "桌面端对话";
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const updatedAt = text(body.updated_at, 64) || new Date().toISOString();
    if (!desktopSessionId) throw new ApiError(400, "invalid_request", "缺少 desktop_session_id");
    const { data, error } = await context.adminDb.rpc("sync_desktop_chat_session", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_desktop_session_id: desktopSessionId,
      p_title: title,
      p_messages: messages,
      p_updated_at: updatedAt,
    });
    if (error) throw new ApiError(503, "chat_sync_failed", "同步桌面端会话失败");
    return json({
      ...(data && typeof data === "object" ? data as Record<string, unknown> : { ok: true }),
      external_send: false,
    });
  }

  if (action === "ack_reminder") {
    const reminderId = text(body.reminder_id, 160);
    if (!reminderId) throw new ApiError(400, "invalid_request", "缺少 reminder_id");
    const ack = body.acknowledged !== false;
    const { error } = await context.adminDb
      .from("reminder_notifications")
      .update({ acknowledged_at: ack ? new Date().toISOString() : null })
      .eq("workspace_id", context.workspaceId)
      .eq("reminder_id", reminderId);
    if (error) throw new ApiError(503, "reminder_unavailable", "更新提醒状态失败");
    return json({ ok: true, reminder_id: reminderId, acknowledged: ack, external_send: false });
  }

  if (action === "delete_reminder") {
    const reminderId = text(body.reminder_id, 160);
    if (!reminderId) throw new ApiError(400, "invalid_request", "缺少 reminder_id");
    const { error } = await context.adminDb
      .from("reminder_notifications")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("reminder_id", reminderId);
    if (error) throw new ApiError(503, "reminder_unavailable", "删除提醒失败");
    return json({ ok: true, reminder_id: reminderId, deleted: true, external_send: false });
  }

  if (action === "update_task") {
    const taskId = text(body.task_id, 160);
    if (!taskId) throw new ApiError(400, "invalid_request", "缺少 task_id");
    const expectedRevision = typeof body.expected_revision === "number" ? body.expected_revision : null;
    const { data, error } = await context.adminDb.rpc("update_task_fields", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_task_id: taskId,
      p_expected_revision: expectedRevision,
      p_title: typeof body.title === "string" ? body.title : null,
      p_due_date: typeof body.due_date === "string" ? body.due_date : null,
      p_note: typeof body.note === "string" ? body.note : null,
      p_stage: typeof body.stage === "string" ? body.stage : null,
    });
    if (error) {
      if (error.message?.includes("stale_revision")) throw new ApiError(409, "stale_revision", "任务已被更新，请刷新后重试");
      if (error.message?.includes("task_missing")) throw new ApiError(404, "not_found", "任务不存在");
      throw new ApiError(503, "task_unavailable", "更新任务失败");
    }
    return json({ ...(data as Record<string, unknown>), external_send: false });
  }

  if (action === "delete_task") {
    const taskId = text(body.task_id, 160);
    if (!taskId) throw new ApiError(400, "invalid_request", "缺少 task_id");
    const expectedRevision = typeof body.expected_revision === "number" ? body.expected_revision : null;
    const { data, error } = await context.adminDb.rpc("delete_task_soft", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_task_id: taskId,
      p_expected_revision: expectedRevision,
    });
    if (error) {
      if (error.message?.includes("stale_revision")) throw new ApiError(409, "stale_revision", "任务已被更新，请刷新后重试");
      throw new ApiError(503, "task_unavailable", "删除任务失败");
    }
    return json({ ...(data as Record<string, unknown>), external_send: false });
  }

  if (action === "update_schedule_item") {
    const inputId = text(body.input_id, 160);
    const inputKind = body.input_kind === "timetable" || body.input_kind === "calendar" ? body.input_kind : null;
    const payload = body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
      ? body.payload
      : null;
    if (!inputId || !inputKind || !payload) {
      throw new ApiError(400, "invalid_request", "日程修改参数无效");
    }
    const { data, error } = await context.adminDb.rpc("update_education_input_item", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_input_id: inputId,
      p_input_kind: inputKind,
      p_payload: payload,
    });
    if (error) {
      if (error.message?.includes("not_found")) throw new ApiError(404, "not_found", "日程项不存在");
      throw new ApiError(503, "schedule_unavailable", "修改日程失败");
    }
    return json({ ...(data as Record<string, unknown>), external_send: false });
  }

  if (action === "delete_schedule_item") {
    const inputId = text(body.input_id, 160);
    if (!inputId) throw new ApiError(400, "invalid_request", "缺少 input_id");
    const { data, error } = await context.adminDb.rpc("delete_education_input_item", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_input_id: inputId,
    });
    if (error) {
      if (error.message?.includes("not_found")) throw new ApiError(404, "not_found", "日程项不存在");
      throw new ApiError(503, "schedule_unavailable", "删除日程失败");
    }
    return json({ ...(data as Record<string, unknown>), external_send: false });
  }

  if (action === "update_student_profile") {
    const studentId = text(body.student_id, 160);
    if (!studentId) throw new ApiError(400, "invalid_request", "缺少 student_id");
    const expectedRevision = typeof body.expected_revision === "number" ? body.expected_revision : null;
    const { data, error } = await context.adminDb.rpc("update_student_profile_fields", {
      target_workspace: context.workspaceId,
      actor_id: context.user.id,
      p_student_id: studentId,
      p_expected_revision: expectedRevision,
      p_name: typeof body.name === "string" ? body.name : null,
      p_class_name: typeof body.class_name === "string" ? body.class_name : null,
      p_traits: Array.isArray(body.traits) ? body.traits : null,
      p_parent_notes: Array.isArray(body.parent_notes) ? body.parent_notes : null,
    });
    if (error) {
      if (error.message?.includes("stale_revision")) throw new ApiError(409, "stale_revision", "学生档案已更新，请刷新后重试");
      throw new ApiError(503, "student_unavailable", "更新学生档案失败");
    }
    return json({ ...(data as Record<string, unknown>), external_send: false });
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
    const status = body.status === "online" || body.status === "busy" || body.status === "offline"
      ? body.status
      : "online";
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
