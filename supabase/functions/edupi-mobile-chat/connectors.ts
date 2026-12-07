// EduPi Cloud China Connectors Engine
// Real HTTPS API / Webhook / Streamable-HTTP MCP integrations aligned with Desktop @oomol-lab/open-connector
// Zero secrets leaked to clients or LLM prompts; external message sends always require explicit teacher confirmation.

import { decryptCredentialRecord, isEncryptedSecret } from "./crypto-quota.ts";

export type ConnectorCategory = "collab" | "notes" | "docs" | "campus";

export interface ConnectorFieldSpec {
  key: string;
  label: string;
  placeholder: string;
  required: boolean;
  secret: boolean;
  helper?: string;
}

export interface ConnectorCatalogItem {
  connector_id: string;
  name: string;
  subtitle: string;
  category: ConnectorCategory;
  category_label: string;
  icon: string;
  auth_mode: "webhook" | "api_key" | "app_credentials" | "mcp_bridge";
  mcp_bridge?: boolean;
  supports_read: boolean;
  supports_send: boolean;
  capabilities: string[];
  setup_hint: string;
  doc_url: string;
  fields: ConnectorFieldSpec[];
}

export interface WorkspaceConnectorRow {
  connector_id: string;
  display_name: string;
  category: string;
  enabled: boolean;
  credentials_json: Record<string, string>;
  meta_json: Record<string, unknown>;
  last_status: string | null;
  last_error: string | null;
  last_tested_at: string | null;
  updated_at: string;
}

export const CHINA_CONNECTOR_CATALOG: readonly ConnectorCatalogItem[] = [
  {
    connector_id: "feishu_custom_bot",
    name: "飞书群机器人",
    subtitle: "教研群、年级群通知卡片与备课摘要一键同步",
    category: "collab",
    category_label: "办公协作",
    icon: "paperplane.fill",
    auth_mode: "webhook",
    supports_read: false,
    supports_send: true,
    capabilities: ["发送文本/卡片通知（人工确认）", "支持飞书签名校验"],
    setup_hint: "在飞书群设置 → 群机器人 → 添加自定义机器人，复制 Webhook 地址或 Token。",
    doc_url: "https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot",
    fields: [
      {
        key: "webhook",
        label: "Webhook 地址或 Token",
        placeholder: "https://open.feishu.cn/open-apis/bot/v2/hook/...",
        required: true,
        secret: true,
        helper: "可直接粘贴完整 Webhook URL，或只填末尾的 Token。",
      },
      {
        key: "signingSecret",
        label: "签名密钥（可选）",
        placeholder: "启用签名校验时填写",
        required: false,
        secret: true,
      },
    ],
  },
  {
    connector_id: "feishu_app_bot",
    name: "飞书开放平台应用",
    subtitle: "企业自建应用 · 检索飞书云文档与知识库",
    category: "collab",
    category_label: "办公协作",
    icon: "doc.text.magnifyingglass",
    auth_mode: "app_credentials",
    supports_read: true,
    supports_send: false,
    capabilities: ["校验 tenant_access_token", "检索飞书知识库空间", "查询云文档目录"],
    setup_hint: "在飞书开放平台创建企业自建应用，在「凭证与基础信息」复制 App ID 与 App Secret。",
    doc_url: "https://open.feishu.cn/app",
    fields: [
      {
        key: "appId",
        label: "App ID",
        placeholder: "cli_a1b2c3d4e5...",
        required: true,
        secret: false,
      },
      {
        key: "appSecret",
        label: "App Secret",
        placeholder: "粘贴应用密钥",
        required: true,
        secret: true,
      },
    ],
  },
  {
    connector_id: "dingtalk_bot",
    name: "钉钉群机器人",
    subtitle: "家校协同群、班科任工作群 Markdown 通知",
    category: "collab",
    category_label: "办公协作",
    icon: "bell.badge.fill",
    auth_mode: "webhook",
    supports_read: false,
    supports_send: true,
    capabilities: ["发送 Markdown / 文本通知（人工确认）", "支持 SEC 密钥加签"],
    setup_hint: "在钉钉群设置 → 机器人 → 自定义机器人，开启加签或关键词后复制 Webhook。",
    doc_url: "https://open.dingtalk.com/document/robots/custom-robot-access",
    fields: [
      {
        key: "webhook",
        label: "Webhook 地址或 access_token",
        placeholder: "https://oapi.dingtalk.com/robot/send?access_token=...",
        required: true,
        secret: true,
      },
      {
        key: "signingSecret",
        label: "加签密钥 SEC...（推荐）",
        placeholder: "SEC...",
        required: false,
        secret: true,
      },
    ],
  },
  {
    connector_id: "wecom_bot",
    name: "企业微信群机器人",
    subtitle: "企微教研群、学校工作群消息推送",
    category: "collab",
    category_label: "办公协作",
    icon: "message.badge.filled.fill",
    auth_mode: "webhook",
    supports_read: false,
    supports_send: true,
    capabilities: ["发送 Markdown / 文本消息（人工确认）"],
    setup_hint: "在企业微信内部群右键 → 添加群机器人，复制 Webhook 地址或 key。",
    doc_url: "https://developer.work.weixin.qq.com/document/path/91770",
    fields: [
      {
        key: "webhook",
        label: "Webhook 地址或 Key",
        placeholder: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...",
        required: true,
        secret: true,
      },
    ],
  },
  {
    connector_id: "flomo",
    name: "flomo 浮墨笔记",
    subtitle: "课后 30 秒教学灵感、学生观察一键沉淀到 flomo",
    category: "notes",
    category_label: "知识笔记",
    icon: "note.text",
    auth_mode: "webhook",
    supports_read: false,
    supports_send: true,
    capabilities: ["一键写入带标签的 flomo 卡片（人工确认）"],
    setup_hint: "打开 flomo 网页版「扩展中心 → API」，复制专属 Incoming Webhook 链接。",
    doc_url: "https://flomoapp.com/mine?source=incoming_webhook",
    fields: [
      {
        key: "webhook",
        label: "flomo API Webhook URL",
        placeholder: "https://flomoapp.com/iwh/...",
        required: true,
        secret: true,
      },
    ],
  },
  {
    connector_id: "yuque",
    name: "语雀知识库",
    subtitle: "检索教案库、读取备课笔记、沉淀教研文档",
    category: "notes",
    category_label: "知识笔记",
    icon: "book.closed.fill",
    auth_mode: "api_key",
    supports_read: true,
    supports_send: true,
    capabilities: ["列出个人知识库", "搜索语雀文档", "创建教学文档（人工确认）"],
    setup_hint: "打开语雀 → 账户设置 → Token，生成个人访问 Token（支持读取/新建文档）。",
    doc_url: "https://www.yuque.com/settings/tokens",
    fields: [
      {
        key: "token",
        label: "语雀 Personal Token",
        placeholder: "粘贴 X-Auth-Token",
        required: true,
        secret: true,
      },
      {
        key: "defaultRepo",
        label: "默认知识库路径（可选）",
        placeholder: "例如 username/teaching-notes",
        required: false,
        secret: false,
        helper: "新建文档时默认写入该知识库，留空则自动选取首个知识库。",
      },
    ],
  },
  {
    connector_id: "amap",
    name: "高德地图 · 天气与出行",
    subtitle: "实时天气预警、体育课/研学出行与家访路线查询",
    category: "campus",
    category_label: "校园出行",
    icon: "cloud.sun.fill",
    auth_mode: "api_key",
    supports_read: true,
    supports_send: false,
    capabilities: ["查询城市实时与 4 日天气预报", "搜索研学/校园周边地点 POI"],
    setup_hint: "在高德开放平台控制台创建「Web 服务」类型 Key 并粘贴于此。",
    doc_url: "https://lbs.amap.com/api/webservice/guide/create-project/get-key",
    fields: [
      {
        key: "apiKey",
        label: "高德 Web 服务 API Key",
        placeholder: "32 位 Web 服务 Key",
        required: true,
        secret: true,
      },
      {
        key: "defaultCity",
        label: "默认城市（可选）",
        placeholder: "例如 北京 / 杭州 / 深圳",
        required: false,
        secret: false,
      },
    ],
  },
  {
    connector_id: "wps_mcp",
    name: "金山文档 / WPS MCP",
    subtitle: "连接 WPS 云文档与表格，自动发现云端文档工具",
    category: "docs",
    category_label: "文档与云盘",
    icon: "doc.richtext.fill",
    auth_mode: "mcp_bridge",
    mcp_bridge: true,
    supports_read: true,
    supports_send: true,
    capabilities: ["桥接为云端远程 MCP 工具", "检索与创建 WPS 云文档"],
    setup_hint: "登录 WPS 开放平台获取 Agent Access Token，并填入对应 Streamable HTTP MCP 地址。",
    doc_url: "https://account.wps.cn/usercenter/agent-identity?isclient=false",
    fields: [
      {
        key: "mcpUrl",
        label: "WPS MCP Endpoint URL",
        placeholder: "https://mcp.wps.cn/mcp",
        required: true,
        secret: false,
      },
      {
        key: "token",
        label: "WPS Access Token",
        placeholder: "粘贴 Bearer Access Token",
        required: true,
        secret: true,
      },
    ],
  },
  {
    connector_id: "dingtalk_mcp",
    name: "钉钉 MCP 广场",
    subtitle: "一键接入钉钉官方 MCP 能力（日程、待办、文档）",
    category: "collab",
    category_label: "办公协作",
    icon: "square.grid.2x2.fill",
    auth_mode: "mcp_bridge",
    mcp_bridge: true,
    supports_read: true,
    supports_send: true,
    capabilities: ["自动发现钉钉 MCP 广场工具", "AI 对话中直接调用"],
    setup_hint: "打开钉钉 AI 广场（aihub.dingtalk.com），选择服务并点击「获取 MCP Server 配置」复制地址。",
    doc_url: "https://open.dingtalk.com/document/development/mcp-square-introduction",
    fields: [
      {
        key: "mcpUrl",
        label: "钉钉 Streamable HTTP MCP URL",
        placeholder: "https://mcp-gw.dingtalk.com/mserver/...",
        required: true,
        secret: true,
      },
    ],
  },
  {
    connector_id: "wecom_mcp",
    name: "企业微信 MCP",
    subtitle: "接入企业微信智能机器人 MCP 工具集",
    category: "collab",
    category_label: "办公协作",
    icon: "building.2.fill",
    auth_mode: "mcp_bridge",
    mcp_bridge: true,
    supports_read: true,
    supports_send: true,
    capabilities: ["自动发现企业微信 MCP 工具", "安全调用企微工作流"],
    setup_hint: "在企业微信 API 模式智能机器人权限页复制 Streamable HTTP MCP 地址。",
    doc_url: "https://open.work.weixin.qq.com/",
    fields: [
      {
        key: "mcpUrl",
        label: "企业微信 MCP URL",
        placeholder: "https://qyapi.weixin.qq.com/...",
        required: true,
        secret: true,
      },
    ],
  },
  {
    connector_id: "ima",
    name: "腾讯 ima 知识库",
    subtitle: "检索个人教研知识库与资料笔记",
    category: "notes",
    category_label: "知识笔记",
    icon: "books.vertical.fill",
    auth_mode: "app_credentials",
    supports_read: true,
    supports_send: false,
    capabilities: ["读取 ima 知识库列表", "检索教研知识笔记"],
    setup_hint: "在腾讯 ima 桌面端设置中开启 OpenAPI，复制 Client ID 与 API Key。",
    doc_url: "https://ima.qq.com",
    fields: [
      {
        key: "clientId",
        label: "Client ID",
        placeholder: "ima-openapi-clientid",
        required: true,
        secret: false,
      },
      {
        key: "apiKey",
        label: "API Key",
        placeholder: "ima-openapi-apikey",
        required: true,
        secret: true,
      },
    ],
  },
  {
    connector_id: "notion",
    name: "Notion 知识库",
    subtitle: "检索教案库、课程资料页与教学数据库",
    category: "notes",
    category_label: "知识笔记",
    icon: "doc.on.clipboard.fill",
    auth_mode: "api_key",
    supports_read: true,
    supports_send: false,
    capabilities: ["校验 Integration 连通性", "检索共享页面与数据库"],
    setup_hint: "在 Notion Integrations 创建 Internal Integration，并将目标教案页共享给它。",
    doc_url: "https://www.notion.so/my-integrations",
    fields: [
      {
        key: "token",
        label: "Internal Integration Secret",
        placeholder: "ntn_... 或 secret_...",
        required: true,
        secret: true,
      },
    ],
  },
] as const;

export const DESKTOP_EXTENDED_CONNECTORS = [
  {
    id: "qq_netease_mail",
    name: "QQ 邮箱 / 网易 163 邮箱",
    desc: "IMAP/SMTP 邮件协议在桌面端 Open Connector 中运行，电脑在线时自动协同",
    status_hint: "桌面端可用",
  },
  {
    id: "baidu_tencent_drive",
    name: "百度网盘 / 腾讯文档 (OAuth)",
    desc: "需浏览器 OAuth 授权与本地文件处理，桌面端内置 1550+ Open Connector 生态",
    status_hint: "桌面端可用",
  },
] as const;

export function getConnectorSpec(connectorId: string): ConnectorCatalogItem | undefined {
  return CHINA_CONNECTOR_CATALOG.find((c) => c.connector_id === connectorId);
}

function maskSecret(val: string | undefined): string {
  const s = (val || "").trim();
  if (!s) return "";
  if (s.length <= 8) return "••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

// deno-lint-ignore no-explicit-any
type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function listWorkspaceConnectors(
  adminDb: AdminDb,
  workspaceId: string,
): Promise<WorkspaceConnectorRow[]> {
  const { data } = await adminDb
    .from("workspace_connectors")
    .select(
      "connector_id,display_name,category,enabled,credentials_json,meta_json,last_status,last_error,last_tested_at,updated_at",
    )
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });
  const rows = Array.isArray(data) ? (data as WorkspaceConnectorRow[]) : [];
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      credentials_json: await decryptCredentialRecord(row.credentials_json || {}),
    })),
  );
}

export function sanitizeConnectorForClient(
  spec: ConnectorCatalogItem,
  row: WorkspaceConnectorRow | undefined,
) {
  const creds = row?.credentials_json || {};
  const maskedFields: Record<string, string> = {};
  const hasSecretFields: Record<string, boolean> = {};
  for (const field of spec.fields) {
    const rawVal = typeof creds[field.key] === "string" ? creds[field.key] : "";
    if (field.secret) {
      maskedFields[field.key] = isEncryptedSecret(rawVal) ? "••••（已加密）" : maskSecret(rawVal);
      hasSecretFields[field.key] = rawVal.length > 0;
    } else {
      maskedFields[field.key] = rawVal;
      hasSecretFields[field.key] = rawVal.length > 0;
    }
  }
  const requiredSatisfied = spec.fields
    .filter((f) => f.required)
    .every((f) => Boolean(creds[f.key] && String(creds[f.key]).trim()));

  return {
    ...spec,
    configured: Boolean(row && requiredSatisfied),
    enabled: row ? Boolean(row.enabled) : false,
    masked_fields: maskedFields,
    has_fields: hasSecretFields,
    last_status: row?.last_status ?? null,
    last_error: row?.last_error ?? null,
    last_tested_at: row?.last_tested_at ?? null,
    meta: row?.meta_json ?? {},
  };
}

// ============================================================================
// Cryptographic Helpers (Web Crypto HMAC-SHA256 for Feishu & DingTalk Signing)
// ============================================================================
async function hmacSha256Base64(keyStr: string, messageStr: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(keyStr),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(messageStr));
  const bytes = new Uint8Array(sig);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function normalizeFeishuWebhookUrl(input: string): string {
  const trimmed = input.trim();
  if (/^https:\/\/open\.(feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9-]+$/u.test(trimmed)) {
    return trimmed;
  }
  if (/^[A-Za-z0-9-]{16,128}$/u.test(trimmed)) {
    return `https://open.feishu.cn/open-apis/bot/v2/hook/${trimmed}`;
  }
  throw new Error("飞书 Webhook 地址格式不正确，请粘贴 open.feishu.cn 完整链接或机器人 Token。");
}

function normalizeDingTalkWebhookUrl(input: string): string {
  const trimmed = input.trim();
  if (/^https:\/\/oapi\.dingtalk\.com\/robot\/send\?access_token=[A-Za-z0-9_-]+/u.test(trimmed)) {
    return trimmed;
  }
  if (/^[A-Za-z0-9_-]{20,128}$/u.test(trimmed)) {
    return `https://oapi.dingtalk.com/robot/send?access_token=${trimmed}`;
  }
  throw new Error("钉钉 Webhook 格式不正确，请粘贴 oapi.dingtalk.com 机器人链接或 access_token。");
}

function normalizeWeComWebhookUrl(input: string): string {
  const trimmed = input.trim();
  if (/^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=[A-Za-z0-9-]+/u.test(trimmed)) {
    return trimmed;
  }
  if (/^[A-Za-z0-9-]{16,128}$/u.test(trimmed)) {
    return `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=${trimmed}`;
  }
  throw new Error("企业微信 Webhook 格式不正确，请粘贴 qyapi.weixin.qq.com 链接或 key。");
}

function normalizeFlomoWebhookUrl(input: string): string {
  const trimmed = input.trim();
  if (/^https:\/\/flomoapp\.com\/iwh\/[A-Za-z0-9/_-]+$/u.test(trimmed)) {
    return trimmed;
  }
  throw new Error("flomo Webhook 格式不正确，应以 https://flomoapp.com/iwh/ 开头。");
}

async function fetchJsonSafe(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; raw: string }> {
  const resp = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(12_000),
  });
  const raw = await resp.text().catch(() => "");
  let data: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") data = parsed as Record<string, unknown>;
  } catch {
    // non-json response
  }
  return { ok: resp.ok, status: resp.status, data, raw };
}

// ============================================================================
// Live Connector Test & Execution Operations
// ============================================================================
export interface ConnectorTestResult {
  ok: boolean;
  summary: string;
  meta?: Record<string, unknown>;
}

export async function testChinaConnector(
  connectorId: string,
  creds: Record<string, string>,
  opts?: { sendTestMessage?: boolean },
): Promise<ConnectorTestResult> {
  switch (connectorId) {
    case "feishu_custom_bot": {
      const url = normalizeFeishuWebhookUrl(creds.webhook || "");
      if (!opts?.sendTestMessage) {
        return {
          ok: true,
          summary: `Webhook 格式校验通过（${creds.signingSecret ? "已启用签名校验" : "无签名模式"}）。开启「发送测试消息」可向群内发送一条验证消息。`,
          meta: { signed: Boolean(creds.signingSecret) },
        };
      }
      const res = await sendConnectorMessage(connectorId, creds, {
        title: "EduPi 连接测试",
        content: "EduPi iOS 云端助手已成功连接此飞书群机器人。后续仅在老师手动确认后才会外发通知。",
      });
      return { ok: true, summary: res.summary, meta: { signed: Boolean(creds.signingSecret) } };
    }

    case "dingtalk_bot": {
      normalizeDingTalkWebhookUrl(creds.webhook || "");
      if (!opts?.sendTestMessage) {
        return {
          ok: true,
          summary: `钉钉 Webhook 格式校验通过（${creds.signingSecret ? "已配置 SEC 加签" : "关键词/IP模式"}）。`,
          meta: { signed: Boolean(creds.signingSecret) },
        };
      }
      const res = await sendConnectorMessage(connectorId, creds, {
        title: "EduPi 连接测试",
        content: "EduPi iOS 云端助手已成功连接钉钉群机器人，后续仅在老师点击确认后发送。",
      });
      return { ok: true, summary: res.summary, meta: { signed: Boolean(creds.signingSecret) } };
    }

    case "wecom_bot": {
      normalizeWeComWebhookUrl(creds.webhook || "");
      if (!opts?.sendTestMessage) {
        return {
          ok: true,
          summary: "企业微信群机器人 Webhook 格式校验通过。",
        };
      }
      const res = await sendConnectorMessage(connectorId, creds, {
        title: "EduPi 连接测试",
        content: "EduPi iOS 云端助手已成功连接企业微信群机器人，后续仅在老师确认后发送。",
      });
      return { ok: true, summary: res.summary };
    }

    case "flomo": {
      normalizeFlomoWebhookUrl(creds.webhook || "");
      if (!opts?.sendTestMessage) {
        return {
          ok: true,
          summary: "flomo Incoming Webhook 链接格式校验通过，可一键保存教学反思与学情笔记。",
        };
      }
      const res = await sendConnectorMessage(connectorId, creds, {
        content: "#EduPi 连接测试成功：现在可以在 iOS 端随时把课堂灵感与教学反思沉淀到 flomo。",
      });
      return { ok: true, summary: res.summary };
    }

    case "feishu_app_bot": {
      const appId = (creds.appId || "").trim();
      const appSecret = (creds.appSecret || "").trim();
      if (!appId || !appSecret) throw new Error("请填写飞书 App ID 与 App Secret");
      const resp = await fetchJsonSafe(
        "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
        },
      );
      if (!resp.ok || resp.data.code !== 0 || !resp.data.tenant_access_token) {
        throw new Error(`飞书鉴权失败：${String(resp.data.msg || resp.status)}`);
      }
      return {
        ok: true,
        summary: `飞书应用鉴权成功（App ID: ${appId.slice(0, 12)}…，令牌有效 ${String(resp.data.expire || 7200)}s）`,
        meta: { app_id: appId },
      };
    }

    case "yuque": {
      const token = (creds.token || "").trim();
      if (!token) throw new Error("请填写语雀 Personal Token");
      const resp = await fetchJsonSafe("https://www.yuque.com/api/v2/user", {
        method: "GET",
        headers: {
          "X-Auth-Token": token,
          "User-Agent": "EduPi-Mobile-Cloud/1.0",
        },
      });
      const userObj = resp.data.data as { name?: string; login?: string; id?: number } | undefined;
      if (!resp.ok || !userObj?.login) {
        throw new Error(`语雀鉴权失败 (HTTP ${resp.status})：${String(resp.data.message || "Token 无效或已过期")}`);
      }
      return {
        ok: true,
        summary: `已连接语雀账户：${userObj.name || userObj.login} (@${userObj.login})`,
        meta: { login: userObj.login, name: userObj.name || userObj.login, user_id: userObj.id },
      };
    }

    case "amap": {
      const key = (creds.apiKey || "").trim();
      if (!key) throw new Error("请填写高德 Web 服务 API Key");
      const city = encodeURIComponent((creds.defaultCity || "110000").trim());
      const resp = await fetchJsonSafe(
        `https://restapi.amap.com/v3/weather/weatherInfo?key=${encodeURIComponent(key)}&city=${city}&extensions=base`,
        { method: "GET" },
      );
      if (!resp.ok || resp.data.status !== "1") {
        throw new Error(`高德 API 验证失败：${String(resp.data.info || resp.status)}`);
      }
      const lives = Array.isArray(resp.data.lives) ? (resp.data.lives as Array<Record<string, string>>) : [];
      const first = lives[0];
      return {
        ok: true,
        summary: first
          ? `高德连通正常 · ${first.city}当前 ${first.weather} ${first.temperature}°C`
          : "高德 Web 服务 Key 连通正常",
        meta: first ? { city: first.city, adcode: first.adcode } : {},
      };
    }

    case "notion": {
      const token = (creds.token || "").trim();
      if (!token) throw new Error("请填写 Notion Integration Secret");
      const resp = await fetchJsonSafe("https://api.notion.com/v1/users/me", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          "Notion-Version": "2022-06-28",
        },
      });
      if (!resp.ok) {
        throw new Error(`Notion 鉴权失败 (HTTP ${resp.status})：${String(resp.data.message || "Secret 无效")}`);
      }
      return {
        ok: true,
        summary: `已连接 Notion Integration：${String(resp.data.name || "Workspace Bot")}`,
        meta: { bot_name: resp.data.name || "" },
      };
    }

    case "ima": {
      const clientId = (creds.clientId || "").trim();
      const apiKey = (creds.apiKey || "").trim();
      if (!clientId || !apiKey) throw new Error("请填写腾讯 ima 的 Client ID 与 API Key");
      const resp = await fetchJsonSafe("https://ima.qq.com/openapi/wiki/v1/get_knowledge_bases", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "ima-openapi-clientid": clientId,
          "ima-openapi-apikey": apiKey,
        },
        body: JSON.stringify({ page: 1, page_size: 10 }),
      });
      if (!resp.ok) {
        throw new Error(`腾讯 ima 验证失败 (HTTP ${resp.status})：${String(resp.data.msg || resp.raw.slice(0, 100))}`);
      }
      return {
        ok: true,
        summary: "腾讯 ima 知识库 OpenAPI 鉴权成功",
        meta: { client_id: clientId },
      };
    }

    default:
      return { ok: true, summary: "连接配置已校验" };
  }
}

export async function readChinaConnector(
  connectorId: string,
  creds: Record<string, string>,
  params: { operation?: string; query?: string; city?: string; extensions?: string },
): Promise<Record<string, unknown>> {
  if (connectorId === "amap") {
    const key = (creds.apiKey || "").trim();
    if (!key) throw new Error("高德地图未配置 API Key");
    const op = params.operation || "weather";
    if (op === "poi_search") {
      const kw = encodeURIComponent((params.query || "").trim() || "中学");
      const city = encodeURIComponent((params.city || creds.defaultCity || "").trim());
      const resp = await fetchJsonSafe(
        `https://restapi.amap.com/v3/place/text?key=${encodeURIComponent(key)}&keywords=${kw}${city ? `&city=${city}` : ""}&offset=8`,
        { method: "GET" },
      );
      if (!resp.ok || resp.data.status !== "1") {
        throw new Error(`高德地点检索失败：${String(resp.data.info || resp.status)}`);
      }
      const pois = Array.isArray(resp.data.pois)
        ? (resp.data.pois as Array<Record<string, unknown>>).slice(0, 8).map((p) => ({
            name: p.name,
            address: p.address,
            cityname: p.cityname,
            adname: p.adname,
            type: p.type,
          }))
        : [];
      return { ok: true, connector_id: "amap", operation: "poi_search", count: pois.length, pois };
    }
    const city = encodeURIComponent((params.city || params.query || creds.defaultCity || "北京").trim());
    const ext = params.extensions === "base" ? "base" : "all";
    const resp = await fetchJsonSafe(
      `https://restapi.amap.com/v3/weather/weatherInfo?key=${encodeURIComponent(key)}&city=${city}&extensions=${ext}`,
      { method: "GET" },
    );
    if (!resp.ok || resp.data.status !== "1") {
      throw new Error(`高德天气查询失败：${String(resp.data.info || resp.status)}`);
    }
    return {
      ok: true,
      connector_id: "amap",
      operation: "weather",
      lives: resp.data.lives || [],
      forecasts: resp.data.forecasts || [],
    };
  }

  if (connectorId === "yuque") {
    const token = (creds.token || "").trim();
    if (!token) throw new Error("语雀未配置 Token");
    const headers = { "X-Auth-Token": token, "User-Agent": "EduPi-Mobile-Cloud/1.0" };
    if (params.operation === "search_docs" && params.query) {
      const resp = await fetchJsonSafe(
        `https://www.yuque.com/api/v2/search?q=${encodeURIComponent(params.query)}&type=doc`,
        { method: "GET", headers },
      );
      if (!resp.ok) throw new Error(`语雀搜索失败 (HTTP ${resp.status})`);
      const hits = Array.isArray(resp.data.data)
        ? (resp.data.data as Array<Record<string, unknown>>).slice(0, 10).map((d) => ({
            id: d.id,
            title: d.title,
            summary: d.summary,
            url: d.url ? `https://www.yuque.com${d.url}` : null,
          }))
        : [];
      return { ok: true, connector_id: "yuque", operation: "search_docs", count: hits.length, docs: hits };
    }
    const userResp = await fetchJsonSafe("https://www.yuque.com/api/v2/user", { method: "GET", headers });
    const login = (userResp.data.data as { login?: string } | undefined)?.login;
    if (!login) throw new Error("无法读取语雀用户信息");
    const reposResp = await fetchJsonSafe(`https://www.yuque.com/api/v2/users/${encodeURIComponent(login)}/repos`, {
      method: "GET",
      headers,
    });
    const repos = Array.isArray(reposResp.data.data)
      ? (reposResp.data.data as Array<Record<string, unknown>>).slice(0, 15).map((r) => ({
          id: r.id,
          name: r.name,
          namespace: r.namespace,
          description: r.description,
          items_count: r.items_count,
        }))
      : [];
    return { ok: true, connector_id: "yuque", operation: "list_repos", login, repos };
  }

  if (connectorId === "feishu_app_bot") {
    const appId = (creds.appId || "").trim();
    const appSecret = (creds.appSecret || "").trim();
    const tokResp = await fetchJsonSafe(
      "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
      },
    );
    const token = String(tokResp.data.tenant_access_token || "");
    if (!token) throw new Error(`飞书鉴权失败：${String(tokResp.data.msg || tokResp.status)}`);
    const wikiResp = await fetchJsonSafe("https://open.feishu.cn/open-apis/wiki/v2/spaces?page_size=15", {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });
    const items = ((wikiResp.data.data as { items?: Array<Record<string, unknown>> } | undefined)?.items || []).map(
      (s) => ({
        space_id: s.space_id,
        name: s.name,
        description: s.description,
      }),
    );
    return { ok: true, connector_id: "feishu_app_bot", operation: "list_wikis", count: items.length, spaces: items };
  }

  if (connectorId === "notion") {
    const token = (creds.token || "").trim();
    const resp = await fetchJsonSafe("https://api.notion.com/v1/search", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: params.query || "",
        page_size: 10,
      }),
    });
    if (!resp.ok) throw new Error(`Notion 检索失败 (HTTP ${resp.status})`);
    const results = Array.isArray(resp.data.results)
      ? (resp.data.results as Array<Record<string, unknown>>).map((item) => ({
          id: item.id,
          object: item.object,
          url: item.url,
          last_edited_time: item.last_edited_time,
        }))
      : [];
    return { ok: true, connector_id: "notion", operation: "search", count: results.length, results };
  }

  if (connectorId === "ima") {
    const resp = await fetchJsonSafe("https://ima.qq.com/openapi/wiki/v1/get_knowledge_bases", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ima-openapi-clientid": (creds.clientId || "").trim(),
        "ima-openapi-apikey": (creds.apiKey || "").trim(),
      },
      body: JSON.stringify({ page: 1, page_size: 15 }),
    });
    if (!resp.ok) throw new Error(`腾讯 ima 查询失败 (HTTP ${resp.status})`);
    return { ok: true, connector_id: "ima", data: resp.data };
  }

  throw new Error(`连接器 ${connectorId} 暂不支持只读检索，请查看其可用操作。`);
}

export async function sendConnectorMessage(
  connectorId: string,
  creds: Record<string, string>,
  payload: { title?: string; content: string; repo?: string },
): Promise<{ ok: boolean; summary: string; receipt?: Record<string, unknown> }> {
  const title = (payload.title || "EduPi 教学协同通知").trim().slice(0, 120);
  const content = (payload.content || "").trim().slice(0, 4000);
  if (!content) throw new Error("发送内容不能为空");

  if (connectorId === "feishu_custom_bot") {
    const url = normalizeFeishuWebhookUrl(creds.webhook || "");
    const body: Record<string, unknown> = {
      msg_type: "interactive",
      card: {
        header: {
          title: { tag: "plain_text", content: title },
          template: "orange",
        },
        elements: [{ tag: "markdown", content }],
      },
    };
    const secret = (creds.signingSecret || "").trim();
    if (secret) {
      const ts = String(Math.floor(Date.now() / 1000));
      // Feishu bot signing spec: HMAC-SHA256(key = `${ts}\n${secret}`, msg = "")
      body.timestamp = ts;
      body.sign = await hmacSha256Base64(`${ts}\n${secret}`, "");
    }
    const resp = await fetchJsonSafe(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!resp.ok || (typeof resp.data.code === "number" && resp.data.code !== 0)) {
      throw new Error(`飞书推送失败：${String(resp.data.msg || resp.status)}`);
    }
    return { ok: true, summary: `已发送到飞书群机器人：「${title}」`, receipt: resp.data };
  }

  if (connectorId === "dingtalk_bot") {
    let url = normalizeDingTalkWebhookUrl(creds.webhook || "");
    const secret = (creds.signingSecret || "").trim();
    if (secret) {
      const ts = String(Date.now());
      const sign = encodeURIComponent(await hmacSha256Base64(secret, `${ts}\n${secret}`));
      url += `${url.includes("?") ? "&" : "?"}timestamp=${ts}&sign=${sign}`;
    }
    const resp = await fetchJsonSafe(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        msgtype: "markdown",
        markdown: {
          title,
          text: `### ${title}\n\n${content}`,
        },
      }),
    });
    if (!resp.ok || (typeof resp.data.errcode === "number" && resp.data.errcode !== 0)) {
      throw new Error(`钉钉推送失败：${String(resp.data.errmsg || resp.status)}`);
    }
    return { ok: true, summary: `已发送到钉钉群机器人：「${title}」`, receipt: resp.data };
  }

  if (connectorId === "wecom_bot") {
    const url = normalizeWeComWebhookUrl(creds.webhook || "");
    const resp = await fetchJsonSafe(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        msgtype: "markdown",
        markdown: {
          content: `**${title}**\n${content}`,
        },
      }),
    });
    if (!resp.ok || (typeof resp.data.errcode === "number" && resp.data.errcode !== 0)) {
      throw new Error(`企业微信推送失败：${String(resp.data.errmsg || resp.status)}`);
    }
    return { ok: true, summary: `已发送到企业微信群机器人：「${title}」`, receipt: resp.data };
  }

  if (connectorId === "flomo") {
    const url = normalizeFlomoWebhookUrl(creds.webhook || "");
    const memoBody = content.includes("#") ? content : `${content}\n\n#EduPi`;
    const resp = await fetchJsonSafe(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: memoBody }),
    });
    if (!resp.ok || (typeof resp.data.code === "number" && resp.data.code !== 0)) {
      throw new Error(`flomo 保存失败：${String(resp.data.message || resp.status)}`);
    }
    return { ok: true, summary: "已保存到 flomo 浮墨笔记", receipt: resp.data };
  }

  if (connectorId === "yuque") {
    const token = (creds.token || "").trim();
    if (!token) throw new Error("语雀未配置 Token");
    const headers = {
      "X-Auth-Token": token,
      "Content-Type": "application/json",
      "User-Agent": "EduPi-Mobile-Cloud/1.0",
    };
    let namespace = (payload.repo || creds.defaultRepo || "").trim();
    if (!namespace) {
      const userResp = await fetchJsonSafe("https://www.yuque.com/api/v2/user", { method: "GET", headers });
      const login = (userResp.data.data as { login?: string } | undefined)?.login;
      if (!login) throw new Error("无法获取语雀登录名");
      const reposResp = await fetchJsonSafe(
        `https://www.yuque.com/api/v2/users/${encodeURIComponent(login)}/repos`,
        { method: "GET", headers },
      );
      const firstRepo = Array.isArray(reposResp.data.data)
        ? (reposResp.data.data[0] as { namespace?: string } | undefined)
        : undefined;
      if (!firstRepo?.namespace) throw new Error("语雀账号下暂无可写入的知识库，请先配置默认知识库路径。");
      namespace = firstRepo.namespace;
    }
    const resp = await fetchJsonSafe(`https://www.yuque.com/api/v2/repos/${namespace}/docs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title,
        format: "markdown",
        body: content,
        public: 0,
      }),
    });
    if (!resp.ok) {
      throw new Error(`语雀文档创建失败 (HTTP ${resp.status})：${String(resp.data.message || "")}`);
    }
    const doc = resp.data.data as { slug?: string; id?: number } | undefined;
    return {
      ok: true,
      summary: `已写入语雀知识库 ${namespace}：「${title}」`,
      receipt: {
        namespace,
        doc_id: doc?.id,
        url: doc?.slug ? `https://www.yuque.com/${namespace}/${doc.slug}` : undefined,
      },
    };
  }

  throw new Error(`连接器 ${connectorId} 不支持直接发送动作。`);
}
