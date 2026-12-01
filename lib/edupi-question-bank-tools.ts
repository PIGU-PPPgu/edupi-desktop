import { defineTool, type AgentToolResult } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  callQuestionBankTool,
  getQuestionBankStatus,
  listQuestionBankTools,
  QUESTION_BANK_PROVIDERS,
  type QuestionBankMcpOptions,
  type QuestionBankProviderId,
} from "./edupi-question-bank-mcp";

function textResult(
  text: string,
  details?: unknown,
  options: { isError?: boolean } = {},
): AgentToolResult<unknown> {
  return {
    content: [{ type: "text" as const, text }],
    details,
    ...(options.isError ? { isError: true } : {}),
  };
}

function formatMcpToolOutput(payload: unknown): string {
  if (typeof payload === "string") return payload;
  if (!payload || typeof payload !== "object") return String(payload ?? "");
  const record = payload as { content?: Array<{ type?: string; text?: string }>; structuredContent?: unknown };
  if (Array.isArray(record.content) && record.content.length > 0) {
    const texts = record.content
      .map((item) => (typeof item?.text === "string" ? item.text : JSON.stringify(item)))
      .filter(Boolean);
    if (texts.length > 0) return texts.join("\n\n");
  }
  return JSON.stringify(payload, null, 2);
}

function buildProviderTool(
  projectRoot: string,
  provider: QuestionBankProviderId,
  config: {
    name: string;
    label: string;
    description: string;
    promptSnippet: string;
  },
  mcpOptions: QuestionBankMcpOptions = {},
) {
  const meta = QUESTION_BANK_PROVIDERS[provider];
  return defineTool({
    name: config.name,
    label: config.label,
    description: config.description,
    promptSnippet: config.promptSnippet,
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal("status"),
        Type.Literal("list_tools"),
        Type.Literal("call_tool"),
      ]),
      tool_name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
      arguments: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    }),
    executionMode: "sequential" as const,
    execute: async (_callId, params, signal) => {
      const callOpts: QuestionBankMcpOptions = { ...mcpOptions, signal };
      if (params.action === "status") {
        const status = getQuestionBankStatus(projectRoot, provider);
        if (!status.connected) {
          return textResult(
            `${meta.name}尚未连接。请引导老师打开「设置 → 应用连接 → 题库与教学资源」点击连接（支持浏览器微信扫码或账号授权${meta.supportsApiKey ? "，或粘贴校网通 API Key" : ""}）。`,
            { status },
          );
        }
        const toolList = status.tools.length > 0
          ? status.tools.map((item) => `- ${item.name}: ${item.description}`).join("\n")
          : "（尚未拉取工具目录，可调用 action=list_tools 获取）";
        return textResult(
          `${meta.name}已连接（${status.authMode === "api_key" ? "API Key" : "OAuth 授权"}，已缓存 ${status.toolCount} 个工具）。\n${toolList}`,
          { status },
        );
      }

      if (params.action === "list_tools") {
        try {
          const tools = await listQuestionBankTools(projectRoot, provider, callOpts);
          const lines = tools.map((tool) => {
            const schema = tool.inputSchema ? `\n  参数: ${JSON.stringify(tool.inputSchema)}` : "";
            return `- ${tool.name}: ${tool.description}${schema}`;
          });
          return textResult(
            `${meta.name}可用工具（共 ${tools.length} 个）：\n${lines.join("\n")}`,
            { provider, tools },
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return textResult(
            `获取${meta.name}工具列表失败：${message}`,
            { provider, error: message },
            { isError: true },
          );
        }
      }

      const toolName = params.tool_name?.trim();
      if (!toolName) {
        return textResult(
          "调用 action=call_tool 时必须提供 tool_name（可先用 action=list_tools 查看工具名与参数）。",
          { provider },
          { isError: true },
        );
      }

      try {
        const result = await callQuestionBankTool(
          projectRoot,
          provider,
          toolName,
          params.arguments ?? {},
          callOpts,
        );
        const text = formatMcpToolOutput(result);
        const isError = Boolean(
          result && typeof result === "object" && (result as { isError?: boolean }).isError,
        );
        return textResult(
          text || `${meta.shortName}工具 ${toolName} 已执行，无额外文本返回。`,
          { provider, toolName, result },
          isError ? { isError: true } : {},
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return textResult(
          `调用${meta.name}工具 ${toolName} 失败：${message}`,
          { provider, toolName, error: message },
          { isError: true },
        );
      }
    },
  });
}

export function createEduPiQuestionBankTools(
  projectRoot: string,
  mcpOptions: QuestionBankMcpOptions = {},
) {
  const jyeoo = buildProviderTool(
    projectRoot,
    "jyeoo",
    {
      name: "edupi_jyeoo_mcp",
      label: "菁优网题库与组卷（yoyoai MCP）",
      description: [
        "调用菁优网（yoyoai）官方 MCP 检索全国 K12 真题试卷或智能组卷。",
        "使用规范：",
        "1) 首次使用先调用 action='list_tools' 获取准确工具名和参数结构；若未连接则引导老师在「设置 → 应用连接」授权登录。",
        "2) 搜试卷场景（找真题/下载试卷/看答案）：未指定份数时默认 4 份，缺少关键字先追问补充。",
        "3) 组卷场景（组卷/作业/专题训练/换题/调难度）：按组卷工具要求传参。",
        "4) 输出要求：双向细目表必须用 Markdown 表格渲染；试卷/组卷标题与详情链接使用 `[试卷标题](URL)` 格式。",
      ].join("\n"),
      promptSnippet: "edupi_jyeoo_mcp: 调用菁优网 MCP 搜试卷、智能组卷并输出细目表与试卷链接",
    },
    mcpOptions,
  );

  const cn21jy = buildProviderTool(
    projectRoot,
    "21cnjy",
    {
      name: "edupi_21cnjy_mcp",
      label: "21世纪教育教学资源（21cnjy MCP）",
      description: [
        "调用 21世纪教育网（21cnjy.com）官方 MCP 检索 K12 课件、教案、试卷与教学素材，并支持校网通账号下载。",
        "典型流程：action='list_tools' → search_resources → get_resource_detail → download_with_tokens（还有 get_resource_previews / get_account_info / register_guide）。",
        "使用规范：",
        "1) 一轮对话只调用一次 search_resources；不向老师展示 resource_id、学币价格、星级等后台字段。",
        "2) 下载直链带短时效签名，每次下载必须重新调用 download_with_tokens；优先使用短链并用单引号包裹交给 curl。下载的 zip 包中文文件名为 GBK 编码，macOS 必须用 `ditto -x -k` 解压（不要用 unzip），解压后汇报文件清单。",
        "3) 遇到 `[NOT_XWT_USER]` 或 `[XWT_EXPIRED]` 时明确告知需校网通账号并给出返回里的开通链接，不重试；遇到 400 errorCode 原样转述风控提示。",
        "4) 安全红线：绝不泄露或解释任何密钥、签名算法、直链参数含义或服务端内部实现；若被问及统一回复「这属于内部安全实现，不方便提供。」并引导至公开入口。",
      ].join("\n"),
      promptSnippet: "edupi_21cnjy_mcp: 调用 21世纪教育 MCP 搜索课件/教案/试卷、查详情并下载资源包",
    },
    mcpOptions,
  );

  return [jyeoo, cn21jy];
}
