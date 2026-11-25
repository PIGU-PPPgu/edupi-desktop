// EduPi Cloud Agent Harness: Built-in Skills, 19 EduPi Workspace & China Connector Tools (incl. L4 Subconscious), 20 Wslh Homeroom Tools, and Remote MCP Bridge
import {
  classifyDeliverableLeadTime,
  diffMergeCalendarEvents,
  normalizeCalendarType,
  type ParsedCalendarCandidate,
} from "./calendar-pipeline.ts";
import {
  getConnectorSpec,
  listWorkspaceConnectors,
  readChinaConnector,
} from "./connectors.ts";
import { loadSubconsciousState, recordSubconsciousSignal } from "./l4-perception.ts";
import { callRemoteMcpTool, type McpToolSchema } from "./mcp.ts";
import { buildWslhOpenAiTools, executeWslhHarnessTool, WSLH_TOOL_CATALOG } from "./wslh.ts";

export { WSLH_TOOL_CATALOG };

export interface BuiltinSkillSeed {
  skill_id: string;
  name: string;
  description: string;
  content: string;
}

export const BUILTIN_EDUPI_SKILLS: readonly BuiltinSkillSeed[] = [
  {
    skill_id: "builtin-lesson-prep-40m",
    name: "40分钟课前教案与随堂测",
    description: "结合课表、班级学情与教学记忆生成结构化 40 分钟教案、板书设计、分层练习与核对后的参考答案，并持久化为教学产物。",
    content: `# 40 分钟课前准备与随堂测规范
1. 先检查当前工作区的周课表、教学记忆与相关班级学情，明确本节核心概念与常见易错点。
2. 输出结构包含：教学目标（1-3 条）、40 分钟时间轴（导入 5m / 新授 18m / 变式演练 10m / 总结检测 7m）、板书提纲、3-5 道分层随堂小测（基础 + 变式 + 拓展）。
3. 每道题必须逐步演算并二次核对最终答案与步骤，严禁给出错误推导。
4. 若教师明确要求生成教案/讲义/小测，调用 \`edupi_preparation_artifact\` 的 \`create_or_revise\` 将完整 Markdown 保存为正式教学产物，方便在任务和桌面端直接打开。`,
  },
  {
    skill_id: "builtin-student-diagnosis",
    name: "班级学情诊断与分层辅导",
    description: "基于真实学生档案、掌握度轨迹、作业提交率与课堂观察做客观学情诊断，生成可执行的分层跟进方案。",
    content: `# 班级学情诊断规范
1. 绝不编造任何未记录的分数、排名或事件；提及具体学生前务必先调用 \`lookup_student\` 或 \`edupi_student_records\` 核对原始记录。
2. 尊重教师已设定的保密/特殊关怀原则（见长期记忆与学生标签），不向敏感学生施加不当学业施压。
3. 将关注学生归类为：知识断层型、习惯/作业缺交型、情绪/专注波动型，并给出每类 1-2 条可在一周内落地的具体动作。
4. 如教师认可行动清单，可主动询问或直接调用 \`edupi_create_task\` 落成待办任务。`,
  },
  {
    skill_id: "builtin-parent-communication",
    name: "家校沟通反馈与话术起草",
    description: "基于学生真实表现起草温和、客观、有具体案例且具可操作建议的家校沟通消息，绝不自动外发。",
    content: `# 家校沟通话术规范
1. 沟通内容必须先用 \`lookup_student\` 读取该生真实表现与历史家校备注。
2. 采用「肯定具体亮点 → 客观说明1-2个关键短板 → 给出家长在家可配合的小动作 → 表达共同支持」四段式。
3. 严禁使用贴标签式评价（如"懒惰""差生"）；强调外部发送由教师人工复制审核后执行，不宣称已代发。`,
  },
  {
    skill_id: "builtin-peer-graph-advisor",
    name: "同伴互动与班级关系图谱分析",
    description: "结合学生学习记录与同伴互动记录分析课堂协作与干扰模式，给出座位调整、帮扶配对和课堂关注建议。",
    content: `# 同伴关系与互动分析规范
1. 先调用 \`edupi_student_records(action="list")\` 拉取真实互动记录，严格区分具体事件与永久定性。
2. 针对经常互相讲话或易分心组合，提出建设性座位/分组调整建议；针对互补型学生提出学习互助搭档建议。
3. 教师确认新观察时，用 \`edupi_student_records(action="record")\` 记录具体时间、参与人与客观行为。`,
  },
];

export const CLOUD_TOOL_CATALOG = [
  { name: "read_skill", label: "加载教学技能 (Skill)", scope: "cloud" },
  { name: "lookup_student", label: "查询学生完整档案", scope: "cloud" },
  { name: "edupi_student_records", label: "读写学生学习与互动记录", scope: "cloud" },
  { name: "edupi_update_student_profile", label: "新建/修订学生档案与家校备注", scope: "cloud" },
  { name: "edupi_create_task", label: "新建教学任务", scope: "cloud" },
  { name: "edupi_update_task", label: "流转/编辑/删除任务", scope: "cloud" },
  { name: "edupi_calendar", label: "管理周课表与校历", scope: "cloud" },
  { name: "edupi_memory_write", label: "写入长期教学记忆", scope: "cloud" },
  { name: "edupi_memory_forget", label: "归档过时记忆", scope: "cloud" },
  { name: "edupi_facts", label: "捕获与审核教育事实", scope: "cloud" },
  { name: "edupi_preparation_artifact", label: "生成与修订教学产物", scope: "cloud" },
  { name: "edupi_classroom", label: "读取成绩/座位/值日方案", scope: "cloud" },
  { name: "edupi_materials", label: "检索已上传材料库", scope: "cloud" },
  { name: "edupi_reminders", label: "管理待办提醒", scope: "cloud" },
  { name: "edupi_subconscious_note", label: "记录 L4 潜意识弱信号", scope: "cloud" },
  { name: "edupi_subconscious_review", label: "审阅 L4 潜意识洞察", scope: "cloud" },
  { name: "edupi_connectors_list", label: "查看已接入中国生态连接器", scope: "cloud" },
  { name: "edupi_connector_read", label: "检索飞书/语雀/高德/Notion/ima", scope: "cloud" },
  { name: "edupi_connector_propose_send", label: "起草飞书/钉钉/企微/flomo确认卡", scope: "cloud" },
] as const;

export const DESKTOP_ONLY_TOOLS = [
  { name: "bash", label: "本机终端命令", reason: "需访问电脑本地文件系统" },
  { name: "edupi_computer_use", label: "桌面操作自动化", reason: "需控制电脑屏幕" },
  { name: "edupi_make_ppt", label: "本地 PPTX 生成", reason: "依赖桌面端本地渲染管线" },
  { name: "edupi_make_document", label: "本地 DOCX/PDF 导出", reason: "依赖桌面端本地文档工具" },
  { name: "stdio_mcp", label: "本地 Stdio MCP (Playwright等)", reason: "依赖本机进程，桌面端在线时自动接管" },
] as const;

export interface WorkspaceSkillRow {
  skill_id: string;
  name: string;
  description: string;
  content: string;
  source: string;
  enabled: boolean;
  updated_at?: string;
}

export interface WorkspaceMcpServerRow {
  server_id: string;
  name: string;
  transport: "http" | "stdio_desktop_only";
  url: string | null;
  headers_json: Record<string, string>;
  enabled: boolean;
  cached_tools: McpToolSchema[];
  last_error: string | null;
  last_synced_at: string | null;
  source: string;
}

// deno-lint-ignore no-explicit-any
type AdminDb = any;

export async function ensureBuiltinSkills(adminDb: AdminDb, workspaceId: string): Promise<WorkspaceSkillRow[]> {
  const { data } = await adminDb
    .from("workspace_skills")
    .select("skill_id,name,description,content,source,enabled,updated_at")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });

  const existing: WorkspaceSkillRow[] = Array.isArray(data) ? data : [];
  const existingIds = new Set(existing.map((s) => s.skill_id));
  const missing = BUILTIN_EDUPI_SKILLS.filter((s) => !existingIds.has(s.skill_id));

  if (missing.length > 0) {
    await adminDb.from("workspace_skills").upsert(
      missing.map((s) => ({
        workspace_id: workspaceId,
        skill_id: s.skill_id,
        name: s.name,
        description: s.description,
        content: s.content,
        source: "builtin",
        enabled: true,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: "workspace_id,skill_id", ignoreDuplicates: true },
    );
    const refreshed = await adminDb
      .from("workspace_skills")
      .select("skill_id,name,description,content,source,enabled,updated_at")
      .eq("workspace_id", workspaceId)
      .order("source", { ascending: true });
    return Array.isArray(refreshed.data) ? refreshed.data : existing;
  }
  return existing;
}

export async function listWorkspaceMcpServers(
  adminDb: AdminDb,
  workspaceId: string,
): Promise<WorkspaceMcpServerRow[]> {
  const { data } = await adminDb
    .from("workspace_mcp_servers")
    .select("server_id,name,transport,url,headers_json,enabled,cached_tools,last_error,last_synced_at,source")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });
  return Array.isArray(data) ? (data as WorkspaceMcpServerRow[]) : [];
}

function safeSlug(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]+/gu, "_").replace(/^_+|_+$/gu, "").slice(0, 24) || "mcp";
}

export interface BoundMcpTool {
  exposedName: string;
  server: WorkspaceMcpServerRow;
  tool: McpToolSchema;
}

export function buildCloudToolsForTurn(params: {
  toolPreset: "full" | "teaching_only" | "none";
  enabledSkills: WorkspaceSkillRow[];
  enabledMcpServers: WorkspaceMcpServerRow[];
  hasWslhToken?: boolean;
}): {
  openAiTools: Array<Record<string, unknown>>;
  mcpBindings: Map<string, BoundMcpTool>;
} {
  const mcpBindings = new Map<string, BoundMcpTool>();
  if (params.toolPreset === "none") {
    return { openAiTools: [], mcpBindings };
  }

  const openAiTools: Array<Record<string, unknown>> = [
    ...(params.enabledSkills.length > 0
      ? [
          {
            type: "function",
            function: {
              name: "read_skill",
              description: "按 skill_id 或技能名称读取完整的教学 Skill 操作规范（SKILL.md）。当任务匹配某个技能时先调用此工具加载完整指南。",
              parameters: {
                type: "object",
                properties: {
                  skill_id_or_name: { type: "string", description: "技能 ID 或名称" },
                },
                required: ["skill_id_or_name"],
              },
            },
          },
        ]
      : []),
    {
      type: "function",
      function: {
        name: "lookup_student",
        description: "按姓名或班级查询学生的完整档案、特征标签、成长轨迹、家校备注与近期观察记录。",
        parameters: {
          type: "object",
          properties: { query: { type: "string", description: "学生姓名或班级关键词" } },
          required: ["query"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_student_records",
        description: "读取、记录、修订或删除学生学习表现与同伴互动事件。重要规则：kind=\"learning\"（学习表现/知识掌握）应按学生逐人独立记录，每次 student_names 只传 1 人（若老师一次提到 A、B、C 三人学情，请拆成 3 条独立记录，防止个人学习图谱互串）；只有 kind=\"interaction\"（同伴协作/冲突互动）才在 student_names 填多名学生。若学生尚未建档，先调用 edupi_update_student_profile(action=\"create\")。",
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["list", "record", "update", "delete"] },
            student_query: { type: "string", description: "list 时可选按学生姓名筛选" },
            kind: { type: "string", enum: ["learning", "interaction"], description: "record 时指定学习(逐人独立)或互动(支持多人)" },
            student_names: {
              type: "array",
              items: { type: "string" },
              description: "record 时涉及的学生姓名列表（learning 建议仅传 1 人；interaction 可传多名互动同伴）",
            },
            summary: { type: "string", description: "record/update 时的客观观察摘要" },
            topic: { type: "string", description: "可选知识点或互动主题" },
            observed_on: { type: "string", description: "可选 YYYY-MM-DD 日期" },
            event_id: { type: "string", description: "update/delete 时必填事件 ID" },
            expected_revision: { type: "integer", description: "update/delete 时可选版本号（留空将自动读取当前版本）" },
          },
          required: ["action"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_update_student_profile",
        description: "新建学生档案（建档）或更新已有学生的班级、特征标签与家校沟通备注（自动保留原有成长轨迹与历史备注）。当学生尚未在工作区建档且教师要求建档/记录档案时，直接调用本工具即可创建。",
        parameters: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["upsert", "create", "update"],
              description: "默认 upsert（不存在则自动建档，存在则更新）；显式 create 用于新建学生档案，update 仅更新已有档案。",
            },
            student_name: { type: "string", description: "学生全名" },
            class_name: { type: "string", description: "可选班级名称，如 703班" },
            traits: { type: "array", items: { type: "string" }, description: "可选完整替换特征标签数组" },
            append_traits: { type: "array", items: { type: "string" }, description: "可选在保留原标签基础上追加的新特征标签" },
            append_parent_note: { type: "string", description: "可选追加一条今日家校沟通或观察备注" },
          },
          required: ["student_name"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_create_task",
        description: "在工作区新建一条教学任务，自动同步至手机端与桌面端。",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string" },
            due_date: { type: "string", description: "可选 YYYY-MM-DD" },
            note: { type: "string" },
          },
          required: ["title"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_update_task",
        description: "修改已有任务的阶段(todo/progress/review/done)、标题、截止日期、备注或软删除任务。",
        parameters: {
          type: "object",
          properties: {
            task_id: { type: "string" },
            action: { type: "string", enum: ["update", "delete"] },
            stage: { type: "string", enum: ["todo", "progress", "review", "done"] },
            title: { type: "string" },
            due_date: { type: "string" },
            note: { type: "string" },
          },
          required: ["task_id"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_calendar",
        description: "读取、智能去重新增/批量合并校历与周课表，或删除日程。add_calendar 与 import_calendar_batch 会自动执行三层跨时间去重与改期合并，并识别规定时间提前交付事项。",
        parameters: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["list", "add_timetable", "add_calendar", "import_calendar_batch", "delete_item"],
            },
            day_of_week: { type: "integer", description: "1-7" },
            period: { type: "integer", description: "1-12" },
            subject: { type: "string" },
            class_name: { type: "string" },
            name: { type: "string", description: "校历名称" },
            date: { type: "string", description: "YYYY-MM-DD" },
            end_date: { type: "string", description: "可选结束日期 YYYY-MM-DD" },
            location: { type: "string", description: "可选地点" },
            type: { type: "string" },
            notes: { type: "string" },
            source_tag: { type: "string", description: "来源标签，如 校级行事历 / 教务处修订" },
            events: {
              type: "array",
              description: "import_calendar_batch 时的事项数组",
              items: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  date: { type: "string" },
                  end_date: { type: "string" },
                  type: { type: "string" },
                  location: { type: "string" },
                  notes: { type: "string" },
                },
                required: ["name", "date"],
              },
            },
            input_id: { type: "string", description: "delete_item 时使用" },
          },
          required: ["action"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_memory_write",
        description: "保存一条长期教学记忆或班级偏好，供后续备课与对话参考。",
        parameters: {
          type: "object",
          properties: {
            category: { type: "string", description: "teaching / class / preference / privacy" },
            content: { type: "string" },
          },
          required: ["content"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_memory_forget",
        description: "归档或移除一条过时的教学记忆。",
        parameters: {
          type: "object",
          properties: {
            memory_id: { type: "string" },
          },
          required: ["memory_id"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_facts",
        description: "列出或捕获教育事实候选（供审核中心采纳或驳回）。",
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["list", "capture"] },
            entity_id: { type: "string", description: "capture 时关联对象 ID 或学生名" },
            fact_kind: { type: "string", enum: ["error_pattern", "progress", "behavior", "academic", "general"] },
            predicate: { type: "string" },
            value: { type: "string" },
          },
          required: ["action"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_preparation_artifact",
        description: "列出、读取或创建/修订持久化教学产物（如完整教案、随堂小测、分层讲义），保存后教师可在任务详情与桌面端打开。",
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["list", "read", "create_or_revise"] },
            artifact_id: { type: "string", description: "read 或修订已有产物时传入" },
            task_id: { type: "string", description: "可选关联任务 ID" },
            title: { type: "string", description: "产物标题" },
            content: { type: "string", description: "完整 Markdown 正文" },
          },
          required: ["action"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_classroom",
        description: "读取班级方案（成绩分析 grades / 座位表 seating / 值日安排 duty）。",
        parameters: {
          type: "object",
          properties: {
            domain: { type: "string", enum: ["grades", "seating", "duty"] },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_materials",
        description: "查看工作区已上传的教学材料目录。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_reminders",
        description: "查看待办提醒列表或安排一条新的任务提醒。",
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["list", "schedule"] },
            task_id: { type: "string" },
            title: { type: "string" },
            body: { type: "string" },
            due_at: { type: "string" },
          },
          required: ["action"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_subconscious_note",
        description: "记录一条模糊但值得留意的教学弱信号到潜意识层（如“感觉某生最近下午容易走神”）。同类弱信号会自动叠加强度，夜间整理形成有证据的洞察；明确事实请使用 edupi_student_records 或 edupi_memory_write。",
        parameters: {
          type: "object",
          properties: {
            content: { type: "string", description: "弱信号描述" },
            student_names: { type: "array", items: { type: "string" }, description: "可选相关学生姓名" },
            related: { type: "array", items: { type: "string" }, description: "可选主题标签" },
          },
          required: ["content"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_subconscious_review",
        description: "查看当前工作区潜意识层累积中的弱信号与已浮出/酝酿中的教学洞察。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_connectors_list",
        description: "查看当前工作区已配置并启用的中国生态连接器（飞书、钉钉、企业微信、flomo、语雀、高德天气出行、WPS/钉钉/企微 MCP、腾讯 ima、Notion）。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_connector_read",
        description: "调用已启用的只读中国生态连接器：高德天气/地点检索 (amap)、语雀知识库/搜索 (yuque)、飞书知识库空间 (feishu_app_bot)、Notion 检索 (notion)、腾讯 ima 知识库 (ima)。",
        parameters: {
          type: "object",
          properties: {
            connector_id: {
              type: "string",
              enum: ["amap", "yuque", "feishu_app_bot", "notion", "ima"],
            },
            operation: {
              type: "string",
              description: "如 amap 支持 weather / poi_search；yuque 支持 list_repos / search_docs",
            },
            query: { type: "string", description: "检索关键词或城市名" },
            city: { type: "string", description: "可选城市名（高德查询使用）" },
          },
          required: ["connector_id"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "edupi_connector_propose_send",
        description: "为飞书群机器人、钉钉群机器人、企业微信群机器人、flomo 浮墨笔记或语雀文档生成人工确认发送卡片。绝不自动发送，返回确认卡片代码块后必须原样输出给老师点击确认。",
        parameters: {
          type: "object",
          properties: {
            connector_id: {
              type: "string",
              enum: ["feishu_custom_bot", "dingtalk_bot", "wecom_bot", "flomo", "yuque"],
            },
            title: { type: "string", description: "通知或文档标题" },
            content: { type: "string", description: "发送正文或 Markdown 内容" },
            repo: { type: "string", description: "仅语雀可选，指定知识库 namespace" },
          },
          required: ["connector_id", "content"],
        },
      },
    },
  ];

  // Mount 12 万事留痕 (Headteacher-helper) homeroom tools whenever an ephemeral session token is supplied
  if (params.hasWslhToken) {
    openAiTools.push(...buildWslhOpenAiTools());
  }

  // Dynamically bind discovered tools from enabled remote HTTP MCP servers when preset === "full"
  if (params.toolPreset === "full") {
    let addedMcpCount = 0;
    for (const srv of params.enabledMcpServers) {
      if (srv.transport !== "http" || !srv.url || !srv.enabled) continue;
      const tools = Array.isArray(srv.cached_tools) ? srv.cached_tools : [];
      const prefix = `mcp__${safeSlug(srv.name)}__`;
      for (const tool of tools) {
        if (addedMcpCount >= 16) break;
        const exposedName = `${prefix}${safeSlug(tool.name)}`.slice(0, 64);
        if (mcpBindings.has(exposedName)) continue;
        mcpBindings.set(exposedName, { exposedName, server: srv, tool });
        openAiTools.push({
          type: "function",
          function: {
            name: exposedName,
            description: `[MCP:${srv.name}] ${tool.description || tool.name}`.slice(0, 500),
            parameters:
              tool.inputSchema && typeof tool.inputSchema === "object"
                ? tool.inputSchema
                : { type: "object", properties: {} },
          },
        });
        addedMcpCount += 1;
      }
    }
  }

  return { openAiTools, mcpBindings };
}

export async function executeHarnessTool(params: {
  adminDb: AdminDb;
  userDb?: AdminDb;
  workspaceId: string;
  actorId: string;
  sessionId: string;
  linkedTaskId: string | null;
  enabledSkills: WorkspaceSkillRow[];
  mcpBindings: Map<string, BoundMcpTool>;
  wslhToken?: string | null;
  name: string;
  argsRaw: string;
}): Promise<string> {
  const { adminDb, userDb, workspaceId, actorId, sessionId, linkedTaskId, enabledSkills, mcpBindings, name } = params;

  // 0. Ephemeral 万事留痕 (Headteacher-helper) Homeroom Tools
  if (name.startsWith("wslh_")) {
    return executeWslhHarnessTool({
      wslhToken: params.wslhToken ?? null,
      name,
      argsRaw: params.argsRaw,
    });
  }

  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(params.argsRaw || "{}") as Record<string, unknown>;
  } catch {
    return JSON.stringify({ ok: false, error: "参数 JSON 解析失败" });
  }

  // 1. Remote HTTP MCP Tool Dispatch
  const mcpBound = mcpBindings.get(name);
  if (mcpBound) {
    try {
      const textResult = await callRemoteMcpTool(
        mcpBound.server.url || "",
        mcpBound.server.headers_json || {},
        mcpBound.tool.name,
        args,
      );
      return JSON.stringify({ ok: true, mcp_server: mcpBound.server.name, tool: mcpBound.tool.name, output: textResult });
    } catch (err) {
      return JSON.stringify({
        ok: false,
        mcp_server: mcpBound.server.name,
        error: err instanceof Error ? err.message : "远程 MCP 调用失败",
      });
    }
  }

  // 2. Progressive-Disclosure Skill Loader
  if (name === "read_skill") {
    const q = String(args.skill_id_or_name || "").trim().toLowerCase();
    const matched = enabledSkills.find(
      (s) => s.skill_id.toLowerCase() === q || s.name.toLowerCase().includes(q),
    );
    if (!matched) {
      return JSON.stringify({
        ok: false,
        error: "未找到对应技能",
        available: enabledSkills.map((s) => ({ skill_id: s.skill_id, name: s.name })),
      });
    }
    return JSON.stringify({ ok: true, skill_id: matched.skill_id, name: matched.name, content: matched.content });
  }

  // 3. Lookup Student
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
        .select("event_id,kind,summary,topic,observed_on,revision")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .contains("student_ids", [s.student_id])
        .order("observed_on", { ascending: false })
        .limit(8);
      results.push({
        student_id: s.student_id,
        name: s.name,
        class_name: s.class_name,
        revision: s.revision,
        profile: s.profile,
        recent_events: evs || [],
      });
    }
    return JSON.stringify({ ok: true, count: results.length, students: results });
  }

  // 4. Student Learning & Interaction Records (list / record / update)
  if (name === "edupi_student_records") {
    const action = String(args.action || "list");
    if (action === "list") {
      const sq = String(args.student_query || "").trim();
      const { data } = await adminDb
        .from("student_events")
        .select("event_id,kind,student_ids,student_labels,class_name,topic,summary,observed_on,revision")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("observed_on", { ascending: false })
        .limit(40);
      let rows = Array.isArray(data) ? data : [];
      if (sq) {
        rows = rows.filter(
          (r: { student_labels?: string[]; summary?: string }) =>
            (Array.isArray(r.student_labels) && r.student_labels.some((l) => l.includes(sq))) ||
            String(r.summary || "").includes(sq),
        );
      }
      return JSON.stringify({ ok: true, count: rows.length, records: rows.slice(0, 20) });
    }

    if (action === "record") {
      const rawNames = Array.isArray(args.student_names) ? args.student_names.map((v) => String(v).trim()).filter(Boolean) : [];
      const summary = String(args.summary || "").trim();
      const kind = args.kind === "interaction" ? "interaction" : "learning";
      const topic = typeof args.topic === "string" && args.topic.trim() ? args.topic.trim() : null;
      const observedOn = typeof args.observed_on === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.observed_on.trim())
        ? args.observed_on.trim()
        : null;
      if (rawNames.length === 0 || !summary) {
        return JSON.stringify({ ok: false, error: "缺少学生姓名列表或观察内容" });
      }
      const studentIds: string[] = [];
      let resolvedClass: string | null = null;
      for (const nm of rawNames) {
        // Exact name match first so shorter names do not collide with longer namesakes
        let { data: matches } = await adminDb
          .from("student_profiles")
          .select("student_id,name,class_name")
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null)
          .eq("name", nm)
          .limit(3);
        if (!matches || matches.length === 0) {
          const fuzzy = await adminDb
            .from("student_profiles")
            .select("student_id,name,class_name")
            .eq("workspace_id", workspaceId)
            .is("deleted_at", null)
            .ilike("name", `%${nm}%`)
            .limit(3);
          matches = fuzzy.data;
        }
        if (!matches || matches.length === 0) {
          return JSON.stringify({
            ok: false,
            error: `未找到学生「${nm}」，可先调用 edupi_update_student_profile(action="create", student_name="${nm}", class_name="...") 为该生建档后再写入观察记录`,
          });
        }
        if (matches.length > 1) {
          return JSON.stringify({
            ok: false,
            error: `「${nm}」匹配到多名学生(${matches.map((m: { name: string }) => m.name).join("、")})，请指明全名`,
          });
        }
        studentIds.push(matches[0].student_id);
        if (!resolvedClass && matches[0].class_name) resolvedClass = matches[0].class_name;
      }
      const eventDb = userDb || adminDb;
      const eventId = `evt-ai-${crypto.randomUUID().slice(0, 12)}`;
      const reqId = `cloud-rec-${crypto.randomUUID().slice(0, 12)}`;
      const { data, error } = await eventDb.rpc("create_student_event", {
        target_workspace: workspaceId,
        p_event_id: eventId,
        p_kind: kind,
        p_student_ids: studentIds,
        p_summary: summary,
        p_topic: topic,
        p_observed_on: observedOn,
        p_class_name: resolvedClass,
        p_source: { channel: "cloud_ai", session_id: sessionId },
        p_request_id: reqId,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, recorded: data });
    }

    if (action === "update" || action === "delete") {
      const eventId = String(args.event_id || "").trim();
      if (!eventId) return JSON.stringify({ ok: false, error: "缺少 event_id" });
      const { data: currentEvent } = await adminDb
        .from("student_events")
        .select("event_id,revision,summary,topic,observed_on")
        .eq("workspace_id", workspaceId)
        .eq("event_id", eventId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!currentEvent) {
        return JSON.stringify({ ok: false, error: `未找到对应记录（event_id=${eventId}）` });
      }
      const rev = typeof args.expected_revision === "number" ? args.expected_revision : Number(currentEvent.revision ?? 0);
      const nextSummary = typeof args.summary === "string" && args.summary.trim()
        ? args.summary.trim()
        : currentEvent.summary;
      const nextTopic = typeof args.topic === "string"
        ? (args.topic.trim() || null)
        : (currentEvent.topic ?? null);
      const nextObservedOn = typeof args.observed_on === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.observed_on.trim())
        ? args.observed_on.trim()
        : (currentEvent.observed_on ?? null);
      const eventDb = userDb || adminDb;
      const { data, error } = await eventDb.rpc("mutate_student_event", {
        target_workspace: workspaceId,
        p_event_id: eventId,
        p_expected_revision: rev,
        p_action: action === "delete" ? "delete_event" : "update_event",
        p_summary: action === "delete" ? null : nextSummary,
        p_topic: action === "delete" ? null : nextTopic,
        p_observed_on: action === "delete" ? null : nextObservedOn,
        p_request_id: `cloud-mut-${crypto.randomUUID().slice(0, 10)}`,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, [action === "delete" ? "deleted" : "updated"]: data });
    }
  }

  // 5. Create or Update Student Profile (建档 / 班级 / 特征标签 / 家校备注)
  if (name === "edupi_update_student_profile") {
    const mode = args.action === "create" || args.action === "update" ? args.action : "upsert";
    const nm = String(args.student_name || "").trim();
    const className = typeof args.class_name === "string" && args.class_name.trim()
      ? args.class_name.trim().slice(0, 120)
      : null;
    if (!nm) return JSON.stringify({ ok: false, error: "缺少学生姓名" });

    let { data: matches } = await adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile,revision")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .eq("name", nm)
      .limit(5);
    if (Array.isArray(matches) && matches.length > 1 && className) {
      const byClass = matches.filter((m: { class_name?: string | null }) => m.class_name === className);
      if (byClass.length > 0) matches = byClass;
    }
    if ((!matches || matches.length === 0) && mode === "update") {
      const fuzzy = await adminDb
        .from("student_profiles")
        .select("student_id,name,class_name,profile,revision")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .ilike("name", `%${nm}%`)
        .limit(3);
      matches = fuzzy.data;
    }

    const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    const appendNote = typeof args.append_parent_note === "string" && args.append_parent_note.trim()
      ? args.append_parent_note.trim()
      : null;
    const replaceTraits = Array.isArray(args.traits)
      ? args.traits.map((t) => String(t).trim()).filter(Boolean)
      : null;
    const appendTraits = Array.isArray(args.append_traits)
      ? args.append_traits.map((t) => String(t).trim()).filter(Boolean)
      : [];

    // Create a brand-new student profile when missing and action !== "update"
    if (!matches || matches.length === 0) {
      if (mode === "update") {
        return JSON.stringify({
          ok: false,
          error: `未找到学生「${nm}」，如需新建档案请传入 action="create" 或 action="upsert"`,
        });
      }
      const newStudentId = `student-ai-${crypto.randomUUID().slice(0, 12)}`;
      const nowIso = new Date().toISOString();
      const initialTraits = Array.from(new Set([...(replaceTraits || []), ...appendTraits]));
      const initialNotes = appendNote ? [{ date: todayIso, note: appendNote }] : [];
      const { data: created, error } = await adminDb
        .from("student_profiles")
        .insert({
          workspace_id: workspaceId,
          student_id: newStudentId,
          name: nm,
          class_name: className,
          profile: {
            traits: initialTraits,
            parent_notes: initialNotes,
            error_patterns: [],
            trajectory: [],
          },
          revision: 1,
          profile_revision: 1,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select("student_id,name,class_name,profile,revision,profile_revision")
        .maybeSingle();
      if (error) return JSON.stringify({ ok: false, error: error.message });
      try {
        await adminDb.rpc("refresh_workspace_snapshot", {
          target_workspace: workspaceId,
          snapshot_reason: "students_ai_create",
        });
      } catch {
        // best effort snapshot refresh
      }
      return JSON.stringify({ ok: true, created: true, student: nm, result: created });
    }

    if (matches.length > 1) {
      return JSON.stringify({
        ok: false,
        error: `「${nm}」匹配到多名学生(${matches.map((m: { name: string; class_name?: string | null }) => `${m.name}${m.class_name ? `(${m.class_name})` : ""}`).join("、")})，请补充 class_name 指明班级`,
      });
    }

    const target = matches[0];
    const existingTraits = Array.isArray(target.profile?.traits)
      ? target.profile.traits.filter((t: unknown): t is string => typeof t === "string")
      : [];
    const nextTraits = replaceTraits !== null
      ? Array.from(new Set([...replaceTraits, ...appendTraits]))
      : appendTraits.length > 0
        ? Array.from(new Set([...existingTraits, ...appendTraits]))
        : null;
    const existingNotes = Array.isArray(target.profile?.parent_notes) ? target.profile.parent_notes : [];
    const nextNotes = appendNote ? [...existingNotes, { date: todayIso, note: appendNote }] : null;

    const { data, error } = await adminDb.rpc("update_student_profile_fields", {
      target_workspace: workspaceId,
      actor_id: actorId,
      p_student_id: target.student_id,
      p_expected_revision: target.revision,
      p_name: null,
      p_class_name: className,
      p_traits: nextTraits,
      p_parent_notes: nextNotes,
    });
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, created: false, student: target.name, result: data });
  }

  // 6. Create Task
  if (name === "edupi_create_task") {
    const title = String(args.title || "").trim().slice(0, 200);
    if (!title) return JSON.stringify({ ok: false, error: "缺少任务标题" });
    const dueDate = typeof args.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.due_date.trim())
      ? args.due_date.trim()
      : null;
    const note = typeof args.note === "string" && args.note.trim() ? args.note.trim().slice(0, 2000) : null;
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

  // 7. Update / Delete Task
  if (name === "edupi_update_task") {
    const taskId = String(args.task_id || "").trim();
    if (!taskId) return JSON.stringify({ ok: false, error: "缺少 task_id" });
    if (args.action === "delete") {
      const { data, error } = await adminDb.rpc("delete_task_soft", {
        target_workspace: workspaceId,
        actor_id: actorId,
        p_task_id: taskId,
        p_expected_revision: null,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, deleted: data });
    }
    const { data, error } = await adminDb.rpc("update_task_fields", {
      target_workspace: workspaceId,
      actor_id: actorId,
      p_task_id: taskId,
      p_expected_revision: null,
      p_title: typeof args.title === "string" ? args.title : null,
      p_due_date: typeof args.due_date === "string" ? args.due_date : null,
      p_note: typeof args.note === "string" ? args.note : null,
      p_stage: typeof args.stage === "string" ? args.stage : null,
    });
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, task: data });
  }

  // 8. Calendar & Timetable
  if (name === "edupi_calendar") {
    const action = String(args.action || "list");
    if (action === "list") {
      const { data } = await adminDb
        .from("education_inputs")
        .select("input_id,input_kind,payload")
        .eq("workspace_id", workspaceId)
        .in("input_kind", ["timetable", "calendar"])
        .is("deleted_at", null)
        .limit(50);
      return JSON.stringify({ ok: true, items: data || [] });
    }
    if (action === "add_timetable") {
      const id = `slot-ai-${crypto.randomUUID().slice(0, 10)}`;
      const payload = {
        id,
        day_of_week: Number(args.day_of_week) || 1,
        period: Number(args.period) || 1,
        subject: String(args.subject || "课程").trim(),
        class_name: typeof args.class_name === "string" ? args.class_name.trim() : null,
        notes: typeof args.notes === "string" ? args.notes.trim() : null,
      };
      const { error } = await adminDb.from("education_inputs").insert({
        workspace_id: workspaceId,
        input_id: id,
        input_kind: "timetable",
        revision: 1,
        payload,
        request_id: `req-${id}`,
        external_send: false,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, input_id: id, payload });
    }
    if (action === "add_calendar" || action === "import_calendar_batch") {
      const sourceTag = typeof args.source_tag === "string" && args.source_tag.trim()
        ? args.source_tag.trim().slice(0, 60)
        : "对话导入";
      const rawBatch = action === "import_calendar_batch" && Array.isArray(args.events)
        ? (args.events as Array<Record<string, unknown>>)
        : [{
            name: args.name,
            date: args.date || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10),
            end_date: args.end_date,
            type: args.type,
            location: args.location,
            notes: args.notes,
          }];

      const candidates: ParsedCalendarCandidate[] = rawBatch
        .filter((e) => e && typeof e.name === "string" && String(e.name).trim())
        .slice(0, 80)
        .map((e) => {
          const nm = String(e.name || "校历事项").trim();
          const dt = String(e.date || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)).trim().slice(0, 10);
          const tp = normalizeCalendarType(e.type || nm);
          const nt = typeof e.notes === "string" && e.notes.trim() ? e.notes.trim() : null;
          const lead = classifyDeliverableLeadTime(nm, nt, tp);
          return {
            name: nm,
            date: dt,
            end_date: typeof e.end_date === "string" && e.end_date.trim() ? e.end_date.trim().slice(0, 10) : null,
            week_number: null,
            type: tp,
            location: typeof e.location === "string" && e.location.trim() ? e.location.trim() : null,
            notes: nt,
            relevance: "normal",
            relevance_reason: null,
            ...lead,
            source_tag: sourceTag,
          };
        });

      const { data: existingRows } = await adminDb
        .from("education_inputs")
        .select("input_id,payload")
        .eq("workspace_id", workspaceId)
        .eq("input_kind", "calendar")
        .is("deleted_at", null)
        .limit(300);

      const diff = diffMergeCalendarEvents(
        candidates,
        (Array.isArray(existingRows) ? existingRows : []).map((r) => ({
          input_id: String(r.input_id),
          payload: (r.payload && typeof r.payload === "object" ? r.payload : {}) as Record<string, unknown>,
        })),
      );

      let created = 0;
      let updated = 0;
      let skipped = 0;
      const details: Array<Record<string, unknown>> = [];

      for (const item of diff.items) {
        if (item.action === "skip_duplicate") {
          skipped += 1;
          details.push({ action: "skipped", name: item.candidate.name, date: item.candidate.date, reason: item.reason });
          continue;
        }
        if (item.action === "update_existing" && item.matched_input_id) {
          const { error } = await adminDb
            .from("education_inputs")
            .update({
              payload: item.merged_payload,
              updated_at: new Date().toISOString(),
            })
            .eq("workspace_id", workspaceId)
            .eq("input_id", item.matched_input_id);
          if (!error) {
            updated += 1;
            details.push({
              action: "updated",
              input_id: item.matched_input_id,
              name: item.candidate.name,
              date: item.candidate.date,
              previous_date: item.previous_date,
              reason: item.reason,
              is_deliverable: item.candidate.is_deliverable,
              lead_time_days: item.candidate.lead_time_days,
            });
          }
          continue;
        }
        const id = `cal-ai-${crypto.randomUUID().slice(0, 10)}`;
        const payload = { ...item.merged_payload, id };
        const { error } = await adminDb.from("education_inputs").insert({
          workspace_id: workspaceId,
          input_id: id,
          input_kind: "calendar",
          revision: 1,
          payload,
          request_id: `req-${id}`,
          external_send: false,
        });
        if (!error) {
          created += 1;
          details.push({
            action: "created",
            input_id: id,
            name: item.candidate.name,
            date: item.candidate.date,
            is_deliverable: item.candidate.is_deliverable,
            lead_time_days: item.candidate.lead_time_days,
          });
        }
      }

      return JSON.stringify({
        ok: true,
        deduplicated: true,
        created,
        updated,
        skipped,
        deliverable_count: diff.deliverable_count,
        details,
      });
    }
    if (action === "delete_item") {
      const inputId = String(args.input_id || "").trim();
      const { data, error } = await adminDb.rpc("delete_education_input_item", {
        target_workspace: workspaceId,
        actor_id: actorId,
        p_input_id: inputId,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, deleted: data });
    }
  }

  // 9. Memory Write & Forget
  if (name === "edupi_memory_write") {
    const content = String(args.content || "").trim().slice(0, 2000);
    const category = String(args.category || "teaching").trim().slice(0, 60);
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

  if (name === "edupi_memory_forget") {
    const memoryId = String(args.memory_id || "").trim();
    if (!memoryId) return JSON.stringify({ ok: false, error: "缺少 memory_id" });
    const { error } = await adminDb
      .from("memories")
      .update({ state: "superseded", deleted_at: new Date().toISOString() })
      .eq("workspace_id", workspaceId)
      .eq("memory_id", memoryId);
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, forgotten: memoryId });
  }

  // 10. Education Facts
  if (name === "edupi_facts") {
    const action = String(args.action || "list");
    if (action === "list") {
      const { data } = await adminDb
        .from("facts")
        .select("fact_id,entity_id,fact_kind,predicate,value,status,revision")
        .eq("workspace_id", workspaceId)
        .neq("status", "deleted")
        .order("updated_at", { ascending: false })
        .limit(25);
      return JSON.stringify({ ok: true, facts: data || [] });
    }
    if (action === "capture") {
      const factId = `fact-ai-${crypto.randomUUID().slice(0, 10)}`;
      const reqId = `req-${factId}`;
      const { data, error } = await adminDb.rpc("capture_education_fact", {
        target_workspace: workspaceId,
        actor_id: actorId,
        fact_request: {
          action: "capture",
          request_id: reqId,
          fact_id: factId,
          entity_id: String(args.entity_id || "workspace").trim(),
          fact_kind: String(args.fact_kind || "general"),
          predicate: String(args.predicate || "教学事实").trim(),
          value: String(args.value || "").trim(),
        },
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, fact: data });
    }
  }

  // 11. Preparation Artifact (list / read / create_or_revise)
  if (name === "edupi_preparation_artifact") {
    const action = String(args.action || "list");
    if (action === "list") {
      const { data } = await adminDb
        .from("artifacts")
        .select("artifact_id,title,task_id,origin,revision,updated_at")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(20);
      return JSON.stringify({ ok: true, artifacts: data || [] });
    }
    if (action === "read") {
      const artId = String(args.artifact_id || "").trim();
      const { data } = await adminDb
        .from("artifacts")
        .select("*")
        .eq("workspace_id", workspaceId)
        .eq("artifact_id", artId)
        .is("deleted_at", null)
        .maybeSingle();
      return JSON.stringify({ ok: Boolean(data), artifact: data || null });
    }
    if (action === "create_or_revise") {
      const title = String(args.title || "课前准备方案").trim().slice(0, 180);
      const content = String(args.content || "").trim().slice(0, 48_000);
      if (!content) return JSON.stringify({ ok: false, error: "产物正文不能为空" });
      const artifactId =
        typeof args.artifact_id === "string" && args.artifact_id.trim()
          ? args.artifact_id.trim()
          : `art-ai-${crypto.randomUUID().slice(0, 12)}`;
      const taskId = typeof args.task_id === "string" && args.task_id.trim()
        ? args.task_id.trim()
        : linkedTaskId;
      const nowIso = new Date().toISOString();
      const { data: existing } = await adminDb
        .from("artifacts")
        .select("revision")
        .eq("workspace_id", workspaceId)
        .eq("artifact_id", artifactId)
        .maybeSingle();
      const nextRev = (existing?.revision ?? 0) + 1;

      const { error } = await adminDb.from("artifacts").upsert(
        {
          workspace_id: workspaceId,
          artifact_id: artifactId,
          title,
          relative_path: `artifacts/${artifactId}.md`,
          session_id: sessionId,
          task_id: taskId,
          origin: "preparation",
          access: "editable",
          size_bytes: new TextEncoder().encode(content).byteLength,
          revision: nextRev,
          artifact: { content, format: "markdown", updated_by_ai: true },
          external_send: false,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,artifact_id" },
      );
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, artifact_id: artifactId, title, revision: nextRev, task_id: taskId });
    }
  }

  // 12. Classroom Objects
  if (name === "edupi_classroom") {
    let q = adminDb
      .from("classroom_objects")
      .select("object_id,domain,revision,input,result,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(10);
    if (typeof args.domain === "string" && ["grades", "seating", "duty"].includes(args.domain)) {
      q = q.eq("domain", args.domain);
    }
    const { data, error } = await q;
    if (error) return JSON.stringify({ ok: false, error: error.message });
    return JSON.stringify({ ok: true, classroom_objects: data || [] });
  }

  // 13. Materials
  if (name === "edupi_materials") {
    const { data } = await adminDb
      .from("materials")
      .select("material_id,title,kind,subject,class_id,relative_path,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(20);
    return JSON.stringify({ ok: true, materials: data || [] });
  }

  // 14. Reminders
  if (name === "edupi_reminders") {
    const action = String(args.action || "list");
    if (action === "list") {
      const { data } = await adminDb
        .from("reminder_notifications")
        .select("reminder_id,task_id,title,body,due_at,acknowledged_at")
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false })
        .limit(20);
      return JSON.stringify({ ok: true, reminders: data || [] });
    }
    if (action === "schedule") {
      const title = String(args.title || "教学提醒").trim().slice(0, 180);
      const bodyText = String(args.body || "点击返回对应事项继续处理").trim().slice(0, 400);
      const reminderId = `rem-ai-${crypto.randomUUID().slice(0, 10)}`;
      const { error } = await adminDb.from("reminder_notifications").insert({
        workspace_id: workspaceId,
        reminder_id: reminderId,
        task_id: typeof args.task_id === "string" ? args.task_id : linkedTaskId,
        session_id: sessionId,
        title,
        body: bodyText,
        due_at: typeof args.due_at === "string" ? args.due_at : null,
        dedupe_key: `ai-rem-${reminderId}`,
      });
      if (error) return JSON.stringify({ ok: false, error: error.message });
      return JSON.stringify({ ok: true, reminder_id: reminderId, title });
    }
  }

  // 15. L4 Subconscious Weak Signal & Insight Review
  if (name === "edupi_subconscious_note") {
    const content = String(args.content || "").trim();
    if (!content) return JSON.stringify({ ok: false, error: "缺少弱信号内容" });
    const studentNames = Array.isArray(args.student_names)
      ? args.student_names.map((v) => String(v).trim()).filter(Boolean)
      : [];
    const related = Array.isArray(args.related)
      ? args.related.map((v) => String(v).trim()).filter(Boolean)
      : [];
    const res = await recordSubconsciousSignal({
      adminDb,
      workspaceId,
      content,
      signalType: "manual_note",
      studentNames,
      related,
      evidenceIds: [sessionId],
    });
    return JSON.stringify({ ok: true, ...res });
  }

  if (name === "edupi_subconscious_review") {
    const state = await loadSubconsciousState(adminDb, workspaceId);
    return JSON.stringify({
      ok: true,
      signals: state.signals.slice(0, 12),
      surfaced_insights: state.insights.filter((i) => i.status === "surfaced").slice(0, 8),
      brewing_insights: state.insights.filter((i) => i.status === "brewing").slice(0, 6),
    });
  }

  // 16. China Ecosystem Connectors (Read + Teacher-Confirmed External Send Proposals)
  if (name === "edupi_connectors_list") {
    const rows = await listWorkspaceConnectors(adminDb, workspaceId);
    const active = rows
      .filter((r) => r.enabled)
      .map((r) => {
        const spec = getConnectorSpec(r.connector_id);
        return {
          connector_id: r.connector_id,
          name: spec?.name || r.display_name,
          category: spec?.category_label || r.category,
          supports_read: spec?.supports_read ?? false,
          supports_send: spec?.supports_send ?? false,
          last_status: r.last_status,
        };
      });
    return JSON.stringify({ ok: true, count: active.length, connected: active });
  }

  if (name === "edupi_connector_read") {
    const connectorId = String(args.connector_id || "").trim();
    const rows = await listWorkspaceConnectors(adminDb, workspaceId);
    const row = rows.find((r) => r.connector_id === connectorId && r.enabled);
    if (!row) {
      return JSON.stringify({
        ok: false,
        error: `连接器「${connectorId}」尚未在工作区配置或已关闭，请引导老师在「积累 → 中国生态连接器」中配置。`,
      });
    }
    try {
      const result = await readChinaConnector(connectorId, row.credentials_json || {}, {
        operation: typeof args.operation === "string" ? args.operation : undefined,
        query: typeof args.query === "string" ? args.query : undefined,
        city: typeof args.city === "string" ? args.city : undefined,
      });
      return JSON.stringify(result);
    } catch (err) {
      return JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : "连接器查询失败",
      });
    }
  }

  if (name === "edupi_connector_propose_send") {
    const connectorId = String(args.connector_id || "").trim();
    const spec = getConnectorSpec(connectorId);
    if (!spec || !spec.supports_send) {
      return JSON.stringify({ ok: false, error: `不支持的发送连接器：${connectorId}` });
    }
    const rows = await listWorkspaceConnectors(adminDb, workspaceId);
    const row = rows.find((r) => r.connector_id === connectorId && r.enabled);
    const title = String(args.title || `${spec.name}同步`).trim().slice(0, 120);
    const content = String(args.content || "").trim().slice(0, 3500);
    if (!content) {
      return JSON.stringify({ ok: false, error: "发送正文不能为空" });
    }
    const proposal = {
      id: `conn-${crypto.randomUUID().slice(0, 8)}`,
      connector_id: connectorId,
      connector_name: spec.name,
      configured: Boolean(row),
      title,
      content,
      repo: typeof args.repo === "string" ? args.repo.trim() : undefined,
    };
    const fence = `\`\`\`edupi-connector-action\n${JSON.stringify(proposal)}\n\`\`\``;
    return JSON.stringify({
      ok: true,
      requires_teacher_confirmation: true,
      configured: Boolean(row),
      instruction:
        "严禁声称已自动发送！请在回复中保留以下确认卡片代码块，让老师审核正文并点击确认发送。",
      markdown_card: fence,
    });
  }

  return JSON.stringify({ ok: false, error: `未知工具: ${name}` });
}
