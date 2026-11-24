// Ephemeral Headteacher-helper (万事留痕) Bridge for EduPi Cloud Harness
// Red Line 4 Security Guarantee:
// - The session token arrives strictly via HTTPS header `x-wslh-session-token` in-memory per turn.
// - It is NEVER written to Supabase DB, NEVER returned in responses, and NEVER logged.
// - Read-only tools query CloudBase gateway directly using native channel `X-Wslh-Client: edupi-ios`.
// - Sensitive write tools NEVER mutate CloudBase server-side; they validate entities read-only
//   and return a structured `edupi-action` proposal card for explicit human confirmation on iOS.
//
// Wire contract verified against Headteacher-helper/cloud/desktopWeb/app.js:
// - POST /api/cloud-function body: { name: "apiCore" | "authContext", data: { action, ...flatParams } }
// - Response envelope: { ok: true, data: T } (or { ok: false, code, message })
// - POST /api/mobile/recordings/list body: {} -> { ok: true, data: { items, ... } }

const WSLH_GATEWAY_BASE = "https://intellhelper.intelliclass.online";
const WSLH_CLIENT_ID = "edupi-ios";

export interface WslhToolMeta {
  name: string;
  label: string;
  mode: "read" | "propose_write";
  category: string;
  description: string;
}

export const WSLH_TOOL_CATALOG: readonly WslhToolMeta[] = [
  {
    name: "wslh_class_brief",
    label: "读取万事留痕今日班情概况",
    mode: "read",
    category: "班务只读",
    description: "读取当前班级的今日缺勤、未确认通知、未交收集与待跟进总数",
  },
  {
    name: "wslh_attendance_query",
    label: "查询班级考勤明细",
    mode: "read",
    category: "班务只读",
    description: "按日期和上午/下午时段查询班级考勤出勤、迟到、请假、缺勤名单",
  },
  {
    name: "wslh_behavior_summary",
    label: "查询行为积分排行与流水",
    mode: "read",
    category: "班务只读",
    description: "查询班级积分排行榜、正负分统计与近期积分记录",
  },
  {
    name: "wslh_student_dossier",
    label: "查询万事留痕学生班务档案",
    mode: "read",
    category: "班务只读",
    description: "按学生姓名或学号拉取该生考勤、积分、作业、风险与随手留痕汇总",
  },
  {
    name: "wslh_homework_and_tasks",
    label: "查询作业登记与通知进度",
    mode: "read",
    category: "班务只读",
    description: "拉取近期班级作业提交/缺交统计与通知/收集完成情况",
  },
  {
    name: "wslh_risks_and_followups",
    label: "查询风险台账与待跟进事项",
    mode: "read",
    category: "班务只读",
    description: "查看班级处置中的风险记录与待跟进家校事项",
  },
  {
    name: "wslh_notes_and_recordings",
    label: "查询随手留痕与谈话录音",
    mode: "read",
    category: "班务只读",
    description: "读取近期班级图文留痕以及谈话录音列表与转写摘要",
  },
  {
    name: "wslh_grades_overview",
    label: "查询成绩分析与考试榜单",
    mode: "read",
    category: "班务只读",
    description: "读取近期考试均分、最高分、及格率、优秀率及各科/学生成绩明细",
  },
  {
    name: "wslh_seating_and_timetable",
    label: "查询智能座位表与班级课表",
    mode: "read",
    category: "班务只读",
    description: "读取当前班级排座方案、学生座号分布与万事留痕班级周课表",
  },
  {
    name: "wslh_duty_and_pe",
    label: "查询今日值日排班与体育考勤",
    mode: "read",
    category: "班务只读",
    description: "读取今日值日组与验收状态、近两周排班及学期体育考勤达标与预警名单",
  },
  {
    name: "wslh_praises_and_shop",
    label: "查询成长表扬与积分商城订单",
    mode: "read",
    category: "班务只读",
    description: "读取近期成长表扬流水、表扬排行与积分商城待核销兑换订单",
  },
  {
    name: "wslh_heartbeat_and_reminders",
    label: "查询班务主动脉搏与提醒",
    mode: "read",
    category: "班务只读",
    description: "读取万事留痕今日主动脉搏巡检信号与未处理班务提醒",
  },
  {
    name: "wslh_propose_behavior_points",
    label: "起草行为积分变更提案",
    mode: "propose_write",
    category: "确认后写入",
    description: "核对学生与分值后生成确认卡片，需老师在手机端点击确认才写入万事留痕",
  },
  {
    name: "wslh_propose_praise",
    label: "起草成长表扬提案",
    mode: "propose_write",
    category: "确认后写入",
    description: "核对学生与 7 类表扬维度后生成成长表扬确认卡片，需老师点击确认后写入",
  },
  {
    name: "wslh_propose_quick_note",
    label: "起草班级随手留痕提案",
    mode: "propose_write",
    category: "确认后写入",
    description: "起草班务留痕卡片，需老师在手机端点击确认后发布",
  },
  {
    name: "wslh_propose_followup",
    label: "起草待跟进事项提案",
    mode: "propose_write",
    category: "确认后写入",
    description: "起草家校待跟进事项卡片，需老师在手机端点击确认后创建",
  },
  {
    name: "wslh_propose_risk_record",
    label: "起草风险处置进展提案",
    mode: "propose_write",
    category: "确认后写入",
    description: "为已有风险台账起草处置跟进记录，需老师在手机端点击确认后追加",
  },
  {
    name: "wslh_propose_notice_task",
    label: "起草班级通知/收集提案",
    mode: "propose_write",
    category: "确认后写入",
    description: "起草班级通知确认或材料收集任务，需老师在手机端点击确认后发布",
  },
  {
    name: "wslh_propose_duty_verify",
    label: "起草值日验收提案",
    mode: "propose_write",
    category: "确认后写入",
    description: "起草今日值日卫生验收合格或返工确认卡片，需老师点击确认后提交",
  },
  {
    name: "wslh_propose_seat_swap",
    label: "起草座位互换提案",
    mode: "propose_write",
    category: "确认后写入",
    description: "核对两名学生后起草互换座号确认卡片，需老师点击确认后执行换座",
  },
] as const;

interface WslhContextSummary {
  classId: string;
  className: string;
  teacherName: string;
}

interface WslhStudentBrief {
  id: string;
  name: string;
  no?: number;
  tags?: string[];
}

interface GatewayEnvelope<T = unknown> {
  ok?: boolean;
  code?: string;
  message?: string;
  error?: string;
  data?: T;
}

async function callWslhGateway<T = unknown>(
  token: string,
  path: string,
  opts: { method?: "GET" | "POST"; body?: Record<string, unknown> } = {},
): Promise<T> {
  const method = opts.method || (opts.body !== undefined ? "POST" : "GET");
  const res = await fetch(`${WSLH_GATEWAY_BASE}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      "X-Wslh-Client": WSLH_CLIENT_ID,
      Authorization: `Bearer ${token}`,
      ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
    },
    ...(method === "POST" ? { body: JSON.stringify(opts.body ?? {}) } : {}),
    signal: AbortSignal.timeout(18_000),
  });
  const text = await res.text();
  let parsed: GatewayEnvelope<T> | null = null;
  try {
    parsed = text ? (JSON.parse(text) as GatewayEnvelope<T>) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok || parsed?.ok === false) {
    const errMsg =
      (typeof parsed?.message === "string" && parsed.message) ||
      (typeof parsed?.error === "string" && parsed.error) ||
      (res.status === 401
        ? "万事留痕登录会话已过期，请在「积累 → 万事留痕班务引擎」重新连接"
        : `万事留痕网关请求失败 (HTTP ${res.status})`);
    const err = new Error(errMsg) as Error & { code?: string; status?: number };
    err.code = parsed?.code || `HTTP_${res.status}`;
    err.status = res.status;
    throw err;
  }
  return (parsed?.data ?? {}) as T;
}

async function callApiCore<T = unknown>(
  token: string,
  action: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  // Headteacher-helper/cloud/desktopWeb/app.js expects flat { ...params, action } inside body.data
  return callWslhGateway<T>(token, "/api/cloud-function", {
    method: "POST",
    body: {
      name: "apiCore",
      data: { ...params, action },
    },
  });
}

async function resolveWslhContext(token: string): Promise<WslhContextSummary> {
  const ctx = await callWslhGateway<Record<string, unknown>>(token, "/api/cloud-function", {
    method: "POST",
    body: { name: "authContext", data: {} },
  });
  const classId = String(ctx?.classId || "").trim();
  const className = String(ctx?.className || "").trim() || "当前班级";
  const teacherName = String(ctx?.teacherName || "").trim() || "班主任";
  if (!classId) {
    throw new Error("万事留痕账号当前未选定活动班级，请先在手机端万事留痕设置中选择班级");
  }
  return { classId, className, teacherName };
}

async function listWslhStudents(token: string, classId: string): Promise<WslhStudentBrief[]> {
  const res = await callApiCore<Array<Record<string, unknown>> | { list?: Array<Record<string, unknown>>; students?: Array<Record<string, unknown>> }>(
    token,
    "students.list",
    { classId },
  );
  const rawList = Array.isArray(res) ? res : (res?.list || res?.students || []);
  return rawList.map((s) => ({
    id: String(s._id || s.id || ""),
    name: String(s.name || "").trim(),
    no: typeof s.no === "number" ? s.no : undefined,
    tags: Array.isArray(s.tags) ? s.tags.filter((t): t is string => typeof t === "string") : [],
  })).filter((s) => s.id && s.name);
}

function matchStudentsByNames(all: WslhStudentBrief[], names: string[]): {
  matched: WslhStudentBrief[];
  unmatched: string[];
  ambiguous: string[];
} {
  const matched: WslhStudentBrief[] = [];
  const unmatched: string[] = [];
  const ambiguous: string[] = [];
  const seen = new Set<string>();

  for (const raw of names) {
    const q = raw.trim();
    if (!q) continue;
    const exact = all.filter((s) => s.name === q);
    const hits = exact.length > 0 ? exact : all.filter((s) => s.name.includes(q));
    if (hits.length === 0) {
      unmatched.push(q);
    } else if (hits.length > 1) {
      ambiguous.push(`${q}(匹配到: ${hits.map((h) => h.name).join("、")})`);
    } else if (!seen.has(hits[0].id)) {
      seen.add(hits[0].id);
      matched.push(hits[0]);
    }
  }
  return { matched, unmatched, ambiguous };
}

function todayBeijingIso(): string {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
}

function inferBehaviorKey(label: string, points: number): string {
  const l = label.trim();
  if (/发言|参与|提问/.test(l)) return "class_participation";
  if (/进步|成绩|提升/.test(l)) return "learning_progress";
  if (/作业.*完成|作业.*优秀|按时/.test(l)) return "homework_complete";
  if (/作业.*未|缺交|忘交/.test(l)) return "homework_missing";
  if (/帮助|互助|同学/.test(l)) return "peer_help";
  if (/值日|扫地/.test(l)) return "duty";
  if (/纪律|讲话|走神/.test(l)) return "class_discipline";
  if (/迟到|早退/.test(l)) return "late_leave";
  if (/缺勤|旷课/.test(l)) return "absence";
  if (/手机/.test(l)) return "phone_violation";
  if (/文明|礼仪/.test(l)) return "civility";
  return points > 0 ? "other" : "class_discipline";
}

const VALID_PRAISE_CATEGORIES = new Set([
  "learning_progress",
  "responsibility",
  "peer_help",
  "labor",
  "sports",
  "arts",
  "class_contribution",
]);

function inferPraiseCategory(raw: string): string {
  const s = raw.trim();
  if (VALID_PRAISE_CATEGORIES.has(s)) return s;
  if (/学习|进步|成绩|作业|提问/.test(s)) return "learning_progress";
  if (/责任|担当|班干|管理/.test(s)) return "responsibility";
  if (/互助|帮助|友善|同学/.test(s)) return "peer_help";
  if (/劳动|值日|卫生/.test(s)) return "labor";
  if (/体育|运动|锻炼/.test(s)) return "sports";
  if (/艺术|音乐|美术|文体/.test(s)) return "arts";
  return "class_contribution";
}

function wrapProposal(proposal: {
  kind:
    | "behavior_points"
    | "quick_note"
    | "followup"
    | "risk_record"
    | "notice_task"
    | "praise"
    | "duty_verify"
    | "seat_swap";
  title: string;
  summary: string;
  classId: string;
  className: string;
  payload: Record<string, unknown>;
}): string {
  const actionObj = {
    actionId: `wslh-act-${crypto.randomUUID().slice(0, 12)}`,
    ...proposal,
  };
  const actionBlock = `\`\`\`edupi-action\n${JSON.stringify(actionObj, null, 2)}\n\`\`\``;
  return JSON.stringify({
    ok: true,
    pending_confirmation: true,
    written_to_server: false,
    instruction:
      "此操作涉及万事留痕真实班务数据，服务端未自动写入。请向老师清晰说明拟写入内容，并在回复末尾原样保留以下 action_block（含 ```edupi-action 围栏），以便老师在 App 内一键点击「确认写入万事留痕」。切勿宣称已经写入成功。",
    action_block: actionBlock,
    proposal: actionObj,
  });
}

export function buildWslhOpenAiTools(): Array<Record<string, unknown>> {
  return [
    {
      type: "function",
      function: {
        name: "wslh_class_brief",
        description: "【万事留痕只读】读取当前班级的今日考勤缺勤数、未确认通知、未提交收集、待跟进事项与班级学生数概况。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_attendance_query",
        description: "【万事留痕只读】查询指定日期和时段（am 上午 / pm 下午）的班级考勤明细，返回缺勤/迟到/请假名单与统计。",
        parameters: {
          type: "object",
          properties: {
            date: { type: "string", description: "YYYY-MM-DD，默认今天" },
            slot: { type: "string", enum: ["am", "pm"], description: "am 或 pm，默认按当前时段" },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_behavior_summary",
        description: "【万事留痕只读】查询当前班级行为积分汇总排行及近期行为积分流水。",
        parameters: {
          type: "object",
          properties: {
            student_name: { type: "string", description: "可选，按学生姓名筛选近期积分流水" },
            limit: { type: "integer", description: "近期流水条数，默认 20" },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_student_dossier",
        description: "【万事留痕只读】按学生姓名查询该生在万事留痕的综合班务档案（行为总分、考勤异常、待办任务、风险台账、随手留痕）。",
        parameters: {
          type: "object",
          properties: {
            student_name: { type: "string", description: "学生姓名" },
          },
          required: ["student_name"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_homework_and_tasks",
        description: "【万事留痕只读】查询当前班级近期作业提交登记情况与通知/材料收集完成进度。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_risks_and_followups",
        description: "【万事留痕只读】查询当前班级所有风险台账（含风险等级与状态）以及待跟进家校事项。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_notes_and_recordings",
        description: "【万事留痕只读】查询近期班级随手留痕图文列表与谈话录音转写摘要。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_grades_overview",
        description: "【万事留痕只读】查询近期考试成绩导入记录、班级均分/最高分/及格率/优秀率与单科/学生成绩明细。",
        parameters: {
          type: "object",
          properties: {
            student_name: { type: "string", description: "可选，按学生姓名筛选成绩明细" },
            exam_keyword: { type: "string", description: "可选，按考试名称关键词筛选" },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_seating_and_timetable",
        description: "【万事留痕只读】查询当前班级座位表排布（含学生座号）以及万事留痕班级周课表。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_duty_and_pe",
        description: "【万事留痕只读】查询今日值日组与验收状态、近两周值日排班，以及学期体育考勤达标率和预警名单。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_praises_and_shop",
        description: "【万事留痕只读】查询近期成长表扬记录与排行榜，以及积分商城待核销兑换订单。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_heartbeat_and_reminders",
        description: "【万事留痕只读】查询万事留痕今日主动脉搏巡检信号与未处理的班务提醒。",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_propose_behavior_points",
        description: "【万事留痕人工确认提案】起草给指定学生加分或扣分的行为积分提案卡片。不会直接写入，需老师在手机端点击确认。",
        parameters: {
          type: "object",
          properties: {
            student_names: {
              type: "array",
              items: { type: "string" },
              description: "涉及的学生姓名列表",
            },
            behavior_label: { type: "string", description: "行为项名称，如：课堂积极参与 / 作业未完成" },
            points: { type: "number", description: "正数加分，负数扣分（-20 到 20 且非 0），如 2 或 -1" },
            fact: { type: "string", description: "客观事实说明" },
            occurred_at: { type: "string", description: "可选 YYYY-MM-DD，默认今天" },
          },
          required: ["student_names", "behavior_label", "points"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_propose_quick_note",
        description: "【万事留痕人工确认提案】起草一条班级随手留痕卡片。不会直接写入，需老师在手机端点击确认。",
        parameters: {
          type: "object",
          properties: {
            content: { type: "string", description: "留痕正文" },
            tag: { type: "string", description: "标签，如：工作记录 / 表扬亮点 / 纪律提醒 / 家校沟通" },
            student_name: { type: "string", description: "可选，关联的学生姓名" },
          },
          required: ["content"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_propose_followup",
        description: "【万事留痕人工确认提案】起草一条家校待跟进事项卡片。不会直接写入，需老师在手机端点击确认。",
        parameters: {
          type: "object",
          properties: {
            student_name: { type: "string", description: "学生姓名" },
            reason: { type: "string", description: "待跟进原因与建议动作" },
            priority: { type: "string", enum: ["low", "medium", "high"] },
          },
          required: ["student_name", "reason"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_propose_risk_record",
        description: "【万事留痕人工确认提案】为已存在的风险台账起草一条新的处置进展记录卡片。不会直接写入，需老师在手机端点击确认。",
        parameters: {
          type: "object",
          properties: {
            student_name: { type: "string", description: "关联学生姓名（用于定位风险台账）" },
            risk_id: { type: "string", description: "可选，已知风险台账 ID" },
            record_action: { type: "string", description: "处置动作，如：电话沟通 / 面谈了解 / 家校协商" },
            content: { type: "string", description: "客观过程记录" },
          },
          required: ["content"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_propose_notice_task",
        description: "【万事留痕人工确认提案】起草一份班级通知确认或材料收集任务卡片。不会直接发布，需老师在手机端点击确认。",
        parameters: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["notice", "collection"] },
            title: { type: "string", description: "通知或收集标题" },
            desc: { type: "string", description: "通知或收集正文说明" },
            deadline: { type: "string", description: "可选截止日期 YYYY-MM-DD" },
          },
          required: ["type", "title", "desc"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_propose_praise",
        description: "【万事留痕人工确认提案】起草一份成长表扬记录卡片（支持多选学生）。不会直接写入，需老师点击确认。",
        parameters: {
          type: "object",
          properties: {
            student_names: {
              type: "array",
              items: { type: "string" },
              description: "受表扬的学生姓名列表",
            },
            category: {
              type: "string",
              enum: [
                "learning_progress",
                "responsibility",
                "peer_help",
                "labor",
                "sports",
                "arts",
                "class_contribution",
              ],
              description: "表扬维度（学习进步/责任担当/同伴互助/热爱劳动/体育风采/艺术特长/班级贡献）",
            },
            fact: { type: "string", description: "具体表扬事迹" },
            occurred_at: { type: "string", description: "可选 YYYY-MM-DD，默认今天" },
          },
          required: ["student_names", "fact"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_propose_duty_verify",
        description: "【万事留痕人工确认提案】起草今日值日卫生验收卡片（合格或返工）。不会直接提交，需老师点击确认。",
        parameters: {
          type: "object",
          properties: {
            result: { type: "string", enum: ["qualified", "rework"], description: "qualified 合格 / rework 返工" },
            note: { type: "string", description: "可选验收备注或返工要求" },
            date: { type: "string", description: "可选 YYYY-MM-DD，默认今天" },
          },
          required: ["result"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "wslh_propose_seat_swap",
        description: "【万事留痕人工确认提案】起草两名学生互换座位的确认卡片。不会直接改座位表，需老师点击确认。",
        parameters: {
          type: "object",
          properties: {
            student_name_a: { type: "string", description: "第一位学生姓名" },
            student_name_b: { type: "string", description: "第二位学生姓名" },
            reason: { type: "string", description: "可选换座原因说明" },
          },
          required: ["student_name_a", "student_name_b"],
        },
      },
    },
  ];
}

export async function executeWslhHarnessTool(params: {
  wslhToken: string | null;
  name: string;
  argsRaw: string;
}): Promise<string> {
  if (!params.wslhToken) {
    return JSON.stringify({
      ok: false,
      error: "当前未连接万事留痕班务引擎。请引导老师在「积累 → 万事留痕班务引擎」中绑定账号后再试。",
    });
  }

  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(params.argsRaw || "{}") as Record<string, unknown>;
  } catch {
    return JSON.stringify({ ok: false, error: "参数 JSON 解析失败" });
  }

  const token = params.wslhToken;
  try {
    const ctx = await resolveWslhContext(token);

    if (params.name === "wslh_class_brief") {
      // Opportunistically try the P1 single-call aggregator if deployed; fall back seamlessly to parallel calls
      try {
        const brief = await callApiCore<Record<string, unknown>>(token, "edupi.context.brief", {
          classId: ctx.classId,
        });
        if (brief && typeof brief === "object" && Object.keys(brief).length > 0) {
          return JSON.stringify({
            ok: true,
            source: "edupi.context.brief",
            classId: ctx.classId,
            className: ctx.className,
            teacherName: ctx.teacherName,
            brief,
          });
        }
      } catch {
        // Not yet deployed — fall through cleanly to standard apiCore actions
      }

      const [dashboard, students, riskStats] = await Promise.all([
        callApiCore<Record<string, unknown>>(token, "dashboard.get", { classId: ctx.classId }),
        listWslhStudents(token, ctx.classId),
        callApiCore<Record<string, unknown>>(token, "risk.stats", {
          classId: ctx.classId,
        }).catch(() => ({ urgent: 0, important: 0, observation: 0 })),
      ]);
      return JSON.stringify({
        ok: true,
        classId: ctx.classId,
        className: ctx.className,
        teacherName: ctx.teacherName,
        studentCount: students.length,
        dashboard,
        riskStats,
      });
    }

    if (params.name === "wslh_attendance_query") {
      const date = typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.date.trim())
        ? args.date.trim()
        : todayBeijingIso();
      const bjHour = (new Date().getUTCHours() + 8) % 24;
      const slot = args.slot === "am" || args.slot === "pm" ? args.slot : bjHour < 12 ? "am" : "pm";
      const rows = await callApiCore<Array<Record<string, unknown>>>(token, "attendance.get", {
        classId: ctx.classId,
        date,
        slot,
      });
      const list = Array.isArray(rows) ? rows : [];
      const submitted = list.some((r) => r.submitted === true);
      const abnormal = list
        .filter((r) => r.status && r.status !== "present")
        .map((r) => ({ name: r.name, no: r.no, status: r.status, remark: r.remark || "" }));
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        date,
        slot,
        submitted,
        totalStudents: list.length,
        presentCount: list.length - abnormal.length,
        abnormalCount: abnormal.length,
        abnormalStudents: abnormal,
      });
    }

    if (params.name === "wslh_behavior_summary") {
      const limit = typeof args.limit === "number" ? Math.min(Math.max(1, Math.round(args.limit)), 40) : 20;
      const studentName = typeof args.student_name === "string" ? args.student_name.trim() : "";
      let studentId: string | undefined;
      if (studentName) {
        const all = await listWslhStudents(token, ctx.classId);
        const found = matchStudentsByNames(all, [studentName]);
        studentId = found.matched[0]?.id;
      }
      const [summary, list] = await Promise.all([
        callApiCore<Record<string, unknown>>(token, "behavior.summary", { classId: ctx.classId }),
        callApiCore<Array<Record<string, unknown>>>(token, "behavior.list", {
          classId: ctx.classId,
          ...(studentId ? { studentId } : {}),
          limit,
        }),
      ]);
      const recentRecords = (Array.isArray(list) ? list : []).slice(0, limit).map((r) => ({
        id: r.recordId || r._id,
        students: Array.isArray(r.studentSnapshots)
          ? (r.studentSnapshots as Array<{ name?: string }>).map((s) => s.name).filter(Boolean)
          : [],
        behaviorLabel: r.behaviorLabel,
        points: r.points,
        fact: r.fact,
        occurredAt: r.occurredAt,
        status: r.status,
      }));
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        summary,
        recentRecords,
      });
    }

    if (params.name === "wslh_student_dossier") {
      const studentName = String(args.student_name || "").trim();
      if (!studentName) return JSON.stringify({ ok: false, error: "请提供学生姓名" });
      const all = await listWslhStudents(token, ctx.classId);
      const { matched, unmatched, ambiguous } = matchStudentsByNames(all, [studentName]);
      if (ambiguous.length > 0) {
        return JSON.stringify({ ok: false, error: `匹配到多名学生：${ambiguous.join("；")}` });
      }
      if (matched.length === 0) {
        return JSON.stringify({ ok: false, error: `在 ${ctx.className} 名单中未找到「${unmatched[0] || studentName}」` });
      }
      const target = matched[0];
      const profile = await callApiCore<Record<string, unknown>>(token, "students.profile", {
        classId: ctx.classId,
        studentId: target.id,
      });
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        student: target,
        summary: profile?.summary ?? null,
        recentBehavior: Array.isArray(profile?.behaviorRecords) ? (profile.behaviorRecords as unknown[]).slice(0, 10) : [],
        recentAttendanceIssues: Array.isArray(profile?.attendanceRecords) ? (profile.attendanceRecords as unknown[]).slice(0, 10) : [],
        risks: Array.isArray(profile?.risks) ? (profile.risks as unknown[]).slice(0, 8) : [],
        followups: Array.isArray(profile?.followups) ? (profile.followups as unknown[]).slice(0, 8) : [],
        moments: Array.isArray(profile?.moments) ? (profile.moments as unknown[]).slice(0, 8) : [],
      });
    }

    if (params.name === "wslh_homework_and_tasks") {
      const [homeworks, tasks] = await Promise.all([
        callApiCore<Array<Record<string, unknown>>>(token, "homework.list", { classId: ctx.classId, limit: 15 }),
        callApiCore<Array<Record<string, unknown>>>(token, "task.list", { classId: ctx.classId, filter: "all" }),
      ]);
      const hwArr = Array.isArray(homeworks) ? homeworks : [];
      const taskArr = Array.isArray(tasks) ? tasks : [];
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        homeworks: hwArr.slice(0, 12).map((h) => ({
          id: h._id,
          title: h.title,
          subject: h.subject,
          date: h.date,
          summary: h.summary,
          totalCount: h.totalCount,
        })),
        classTasks: taskArr.slice(0, 12).map((t) => ({
          id: t._id,
          type: t.type,
          title: t.title,
          completedCount: t.completedCount,
          totalCount: t.totalCount,
          status: t.status,
        })),
      });
    }

    if (params.name === "wslh_risks_and_followups") {
      const [risks, followups] = await Promise.all([
        callApiCore<Array<Record<string, unknown>>>(token, "risk.list", { classId: ctx.classId }),
        callApiCore<Array<Record<string, unknown>>>(token, "followup.list", { classId: ctx.classId, status: "open" }),
      ]);
      const riskArr = Array.isArray(risks) ? risks : [];
      const fuArr = Array.isArray(followups) ? followups : [];
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        risks: riskArr.slice(0, 15).map((r) => ({
          id: r.id || r._id,
          studentName: r.studentName,
          level: r.level,
          status: r.status,
          title: r.title,
          reason: r.reason,
          lastAction: r.lastAction,
          lastUpdate: r.lastUpdate,
        })),
        openFollowups: fuArr.slice(0, 15).map((f) => ({
          id: f._id || f.id,
          studentName: f.studentName,
          reason: f.reason,
          priority: f.priority,
          stage: f.stage,
          status: f.status,
        })),
      });
    }

    if (params.name === "wslh_notes_and_recordings") {
      const [moments, recRes] = await Promise.all([
        callApiCore<Array<Record<string, unknown>>>(token, "moments.list", { classId: ctx.classId }),
        callWslhGateway<{ items?: Array<Record<string, unknown>> }>(
          token,
          "/api/mobile/recordings/list",
          { method: "POST", body: {} },
        ).catch(() => ({ items: [] })),
      ]);
      const momArr = Array.isArray(moments) ? moments : [];
      const recItems = Array.isArray(recRes?.items) ? recRes.items : [];
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        moments: momArr.slice(0, 12).map((m) => ({
          id: m._id || m.id,
          tag: m.tag,
          studentName: m.studentName,
          content: m.content,
          time: m.time || m.createdAt,
        })),
        recordings: recItems.slice(0, 8).map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category,
          recordedAt: r.recordedAt,
          durationMs: r.durationMs,
          students: r.students,
          parse: r.parse,
        })),
      });
    }

    if (params.name === "wslh_grades_overview") {
      const res = await callApiCore<
        Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>> }
      >(token, "gradeAnalysis.listImports", {
        classId: ctx.classId,
        paginated: true,
        pageSize: 15,
      });
      const exams = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
      const kw = typeof args.exam_keyword === "string" ? args.exam_keyword.trim().toLowerCase() : "";
      const studentQ = typeof args.student_name === "string" ? args.student_name.trim() : "";
      const filteredExams = kw
        ? exams.filter((e) => String(e.title || e.examName || "").toLowerCase().includes(kw))
        : exams;
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        examCount: filteredExams.length,
        exams: filteredExams.slice(0, 5).map((e) => {
          const rows = Array.isArray(e.rows)
            ? (e.rows as Array<Record<string, unknown>>)
            : Array.isArray(e.students)
              ? (e.students as Array<Record<string, unknown>>)
              : [];
          const pickedRows = studentQ
            ? rows.filter((r) => String(r.studentName || r.name || "").includes(studentQ))
            : rows.slice(0, 12);
          return {
            title: e.title || e.examName,
            date: e.examDate || e.date,
            subjects: e.subjects,
            studentCount: e.studentCount ?? rows.length,
            averageTotal: e.averageTotal,
            maxTotal: e.maxTotal,
            minTotal: e.minTotal,
            passRate: e.passRate,
            excellentRate: e.excellentRate,
            sampleRows: pickedRows.slice(0, 12).map((r) => ({
              name: r.studentName || r.name,
              total: r.total ?? r.totalScore,
              rank: r.rank ?? r.classRank,
              scores: r.scores,
            })),
          };
        }),
      });
    }

    if (params.name === "wslh_seating_and_timetable") {
      const [seatCtx, timetable] = await Promise.all([
        callApiCore<Record<string, unknown>>(token, "seating.context", { classId: ctx.classId }).catch(() => ({})),
        callApiCore<Record<string, unknown> | null>(token, "class.timetable.get", { classId: ctx.classId }).catch(() => null),
      ]);
      const studentsRaw = Array.isArray(seatCtx?.students)
        ? (seatCtx.students as Array<Record<string, unknown>>)
        : [];
      const plansRaw = Array.isArray(seatCtx?.plans)
        ? (seatCtx.plans as Array<Record<string, unknown>>)
        : [];
      const entries = Array.isArray(timetable?.entries)
        ? (timetable.entries as Array<Record<string, unknown>>)
        : [];
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        seatingPlans: plansRaw.slice(0, 3).map((p) => ({
          id: p._id || p.id,
          title: p.title,
          layout: p.layout,
          status: p.status,
        })),
        seatedStudents: studentsRaw.slice(0, 60).map((s) => ({
          id: s._id || s.id,
          name: s.name,
          no: s.no,
          seatNo: s.seatNo,
        })),
        classTimetable: {
          title: timetable?.title || null,
          entryCount: entries.length,
          entries: entries.slice(0, 45),
        },
      });
    }

    if (params.name === "wslh_duty_and_pe") {
      const [dutyToday, dutySchedule, peStat] = await Promise.all([
        callApiCore<Record<string, unknown>>(token, "duty.getToday", { classId: ctx.classId }).catch(() => ({})),
        callApiCore<Record<string, unknown>>(token, "duty.schedule", { classId: ctx.classId, weeks: 2 }).catch(() => ({})),
        callApiCore<Record<string, unknown>>(token, "pe.semesterStat", { classId: ctx.classId }).catch(() => ({})),
      ]);
      const peStudents = Array.isArray(peStat?.students)
        ? (peStat.students as Array<Record<string, unknown>>)
        : [];
      const peWarnings = peStudents.filter((s) => s.warning === true || (typeof s.rate === "number" && s.rate < 0.75));
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        dutyToday,
        upcomingDuty: Array.isArray(dutySchedule?.schedule)
          ? (dutySchedule.schedule as Array<Record<string, unknown>>).slice(0, 7)
          : [],
        peSummary: {
          totalSessions: peStat?.totalSessions ?? 0,
          classRate: peStat?.classRate ?? null,
          warningCount: peStat?.warningCount ?? peWarnings.length,
          warningStudents: peWarnings.slice(0, 12),
        },
      });
    }

    if (params.name === "wslh_praises_and_shop") {
      const [praises, praiseStats, shopOverview, pendingOrders] = await Promise.all([
        callApiCore<Array<Record<string, unknown>>>(token, "praise.list", { classId: ctx.classId, limit: 15 }).catch(() => []),
        callApiCore<Record<string, unknown>>(token, "praise.stats", { classId: ctx.classId }).catch(() => ({})),
        callApiCore<Record<string, unknown>>(token, "behavior.shop.teacher.overview", { classId: ctx.classId }).catch(() => ({})),
        callApiCore<Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>> }>(
          token,
          "behavior.shop.teacher.orders",
          { classId: ctx.classId, status: "pending" },
        ).catch(() => []),
      ]);
      const orderArr = Array.isArray(pendingOrders)
        ? pendingOrders
        : Array.isArray(pendingOrders?.items)
          ? pendingOrders.items
          : [];
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        praiseStats,
        recentPraises: (Array.isArray(praises) ? praises : []).slice(0, 12).map((p) => ({
          id: p.recordId || p._id,
          students: p.studentNames || (Array.isArray(p.studentSnapshots) ? (p.studentSnapshots as Array<Record<string, unknown>>).map((s) => s.name) : []),
          category: p.category,
          fact: p.fact,
          occurredAt: p.occurredAt,
        })),
        shopOverview,
        pendingShopOrders: orderArr.slice(0, 15).map((o) => ({
          orderId: o.orderId || o._id || o.id,
          studentName: o.studentName,
          productName: o.productName,
          points: o.points,
          status: o.status,
        })),
      });
    }

    if (params.name === "wslh_heartbeat_and_reminders") {
      const [heartbeats, reminders] = await Promise.all([
        callApiCore<Array<Record<string, unknown>>>(token, "heartbeat.list", { classId: ctx.classId, status: "active" }).catch(() => []),
        callApiCore<Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>> }>(
          token,
          "mobile.reminders.list",
          { classId: ctx.classId },
        ).catch(() => []),
      ]);
      const remArr = Array.isArray(reminders)
        ? reminders
        : Array.isArray(reminders?.items)
          ? reminders.items
          : [];
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        activeHeartbeats: (Array.isArray(heartbeats) ? heartbeats : []).slice(0, 10),
        mobileReminders: remArr.slice(0, 10),
      });
    }

    // === 8 Human-in-the-Loop Proposal Tools (STRICTLY NO SERVER-SIDE WRITE) ===

    if (params.name === "wslh_propose_behavior_points") {
      const rawNames = Array.isArray(args.student_names)
        ? args.student_names.map((n) => String(n).trim()).filter(Boolean)
        : [];
      const behaviorLabel = String(args.behavior_label || "").trim().slice(0, 40);
      const rawPoints = Math.round(Number(args.points));
      const points = Number.isFinite(rawPoints) ? Math.max(-20, Math.min(20, rawPoints)) : 0;
      const fact = typeof args.fact === "string" ? args.fact.trim().slice(0, 500) : "";
      const occurredAt =
        typeof args.occurred_at === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.occurred_at.trim())
          ? args.occurred_at.trim()
          : todayBeijingIso();

      if (rawNames.length === 0 || !behaviorLabel || points === 0) {
        return JSON.stringify({ ok: false, error: "需要学生姓名列表、行为项与非零分值（-20 到 20）" });
      }
      const all = await listWslhStudents(token, ctx.classId);
      const { matched, unmatched, ambiguous } = matchStudentsByNames(all, rawNames);
      if (ambiguous.length > 0 || unmatched.length > 0 || matched.length === 0) {
        return JSON.stringify({
          ok: false,
          error: `学生姓名核对未完全匹配${unmatched.length ? `（未找到: ${unmatched.join("、")}）` : ""}${ambiguous.length ? `（重名: ${ambiguous.join("、")}）` : ""}`,
        });
      }
      const sign = points > 0 ? `+${points}` : String(points);
      return wrapProposal({
        kind: "behavior_points",
        title: `行为积分 ${sign} 分 · ${behaviorLabel}`,
        summary: `${matched.map((m) => m.name).join("、")}（${ctx.className}）${fact ? ` · ${fact}` : ""}`,
        classId: ctx.classId,
        className: ctx.className,
        payload: {
          studentIds: matched.map((m) => m.id),
          studentNames: matched.map((m) => m.name),
          behaviorKey: inferBehaviorKey(behaviorLabel, points),
          behaviorLabel,
          points,
          fact,
          occurredAt,
        },
      });
    }

    if (params.name === "wslh_propose_quick_note") {
      const content = String(args.content || "").trim();
      const tag = String(args.tag || "工作记录").trim();
      const studentName = typeof args.student_name === "string" ? args.student_name.trim() : "";
      if (!content) return JSON.stringify({ ok: false, error: "留痕正文不能为空" });
      let studentId: string | undefined;
      let resolvedName: string | undefined;
      if (studentName) {
        const all = await listWslhStudents(token, ctx.classId);
        const found = matchStudentsByNames(all, [studentName]);
        if (found.matched[0]) {
          studentId = found.matched[0].id;
          resolvedName = found.matched[0].name;
        }
      }
      return wrapProposal({
        kind: "quick_note",
        title: `随手留痕 · ${tag}`,
        summary: `${resolvedName ? `${resolvedName}：` : ""}${content.slice(0, 100)}`,
        classId: ctx.classId,
        className: ctx.className,
        payload: {
          content,
          tag,
          ...(studentId ? { studentId, studentName: resolvedName } : {}),
        },
      });
    }

    if (params.name === "wslh_propose_followup") {
      const studentName = String(args.student_name || "").trim();
      const reason = String(args.reason || "").trim();
      const priority = args.priority === "high" || args.priority === "low" ? args.priority : "medium";
      if (!studentName || !reason) return JSON.stringify({ ok: false, error: "缺少学生姓名或跟进原因" });
      const all = await listWslhStudents(token, ctx.classId);
      const found = matchStudentsByNames(all, [studentName]);
      const student = found.matched[0];
      return wrapProposal({
        kind: "followup",
        title: `新建待跟进 · ${student?.name || studentName}`,
        summary: reason.slice(0, 120),
        classId: ctx.classId,
        className: ctx.className,
        payload: {
          ...(student ? { studentId: student.id } : {}),
          studentName: student?.name || studentName,
          reason,
          priority,
        },
      });
    }

    if (params.name === "wslh_propose_risk_record") {
      const content = String(args.content || "").trim();
      const recordAction = String(args.record_action || "家校沟通与跟进").trim();
      let riskId = typeof args.risk_id === "string" ? args.risk_id.trim() : "";
      const studentName = typeof args.student_name === "string" ? args.student_name.trim() : "";
      if (!content) return JSON.stringify({ ok: false, error: "处置内容不能为空" });

      const riskRes = await callApiCore<Array<Record<string, unknown>>>(token, "risk.list", {
        classId: ctx.classId,
      });
      const riskArr = Array.isArray(riskRes) ? riskRes : [];
      let targetRisk: Record<string, unknown> | undefined;
      if (riskId) {
        targetRisk = riskArr.find((r) => String(r.id || r._id) === riskId);
      } else if (studentName) {
        targetRisk = riskArr.find(
          (r) => r.status !== "closed" && String(r.studentName || "").includes(studentName),
        );
      }
      if (!targetRisk) {
        return JSON.stringify({
          ok: false,
          error: "未找到对应的活跃风险台账。请先调用 wslh_risks_and_followups 核对 risk_id 或在工作区新建风险台账。",
        });
      }
      riskId = String(targetRisk.id || targetRisk._id || "");
      return wrapProposal({
        kind: "risk_record",
        title: `追加风险跟进 · ${String(targetRisk.studentName || "")}`,
        summary: `${recordAction}：${content.slice(0, 100)}`,
        classId: ctx.classId,
        className: ctx.className,
        payload: {
          riskId,
          riskTitle: String(targetRisk.title || ""),
          recordAction,
          content,
        },
      });
    }

    if (params.name === "wslh_propose_notice_task") {
      const type = args.type === "collection" ? "collection" : "notice";
      const title = String(args.title || "").trim();
      const desc = String(args.desc || "").trim();
      const deadline =
        typeof args.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.deadline.trim())
          ? args.deadline.trim()
          : undefined;
      if (!title || !desc) return JSON.stringify({ ok: false, error: "标题和正文不能为空" });
      return wrapProposal({
        kind: "notice_task",
        title: `发布${type === "collection" ? "材料收集" : "班级通知"} · ${title}`,
        summary: desc.slice(0, 110),
        classId: ctx.classId,
        className: ctx.className,
        payload: {
          type,
          title,
          desc,
          ...(deadline ? { deadline } : {}),
        },
      });
    }

    if (params.name === "wslh_propose_praise") {
      const rawNames = Array.isArray(args.student_names)
        ? args.student_names.map((n) => String(n).trim()).filter(Boolean)
        : [];
      const fact = String(args.fact || "").trim().slice(0, 500);
      const category = inferPraiseCategory(String(args.category || "learning_progress"));
      const occurredAt =
        typeof args.occurred_at === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.occurred_at.trim())
          ? args.occurred_at.trim()
          : todayBeijingIso();
      if (rawNames.length === 0 || !fact) {
        return JSON.stringify({ ok: false, error: "需要受表扬的学生姓名列表与具体事迹" });
      }
      const all = await listWslhStudents(token, ctx.classId);
      const { matched, unmatched, ambiguous } = matchStudentsByNames(all, rawNames);
      if (ambiguous.length > 0 || unmatched.length > 0 || matched.length === 0) {
        return JSON.stringify({
          ok: false,
          error: `学生姓名核对未完全匹配${unmatched.length ? `（未找到: ${unmatched.join("、")}）` : ""}${ambiguous.length ? `（重名: ${ambiguous.join("、")}）` : ""}`,
        });
      }
      return wrapProposal({
        kind: "praise",
        title: `成长表扬 · ${matched.map((m) => m.name).join("、")}`,
        summary: fact.slice(0, 120),
        classId: ctx.classId,
        className: ctx.className,
        payload: {
          studentIds: matched.map((m) => m.id),
          studentNames: matched.map((m) => m.name),
          category,
          fact,
          occurredAt,
          includeInGrowthReport: true,
        },
      });
    }

    if (params.name === "wslh_propose_duty_verify") {
      const result = args.result === "rework" ? "rework" : "qualified";
      const note = typeof args.note === "string" ? args.note.trim().slice(0, 200) : "";
      const date =
        typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.date.trim())
          ? args.date.trim()
          : todayBeijingIso();
      return wrapProposal({
        kind: "duty_verify",
        title: `今日值日验收 · ${result === "qualified" ? "合格通过" : "标记返工"}`,
        summary: note || `${date} ${ctx.className} 值日卫生${result === "qualified" ? "验收合格" : "需返工整改"}`,
        classId: ctx.classId,
        className: ctx.className,
        payload: {
          date,
          result,
          ...(note ? { note } : {}),
        },
      });
    }

    if (params.name === "wslh_propose_seat_swap") {
      const nameA = String(args.student_name_a || "").trim();
      const nameB = String(args.student_name_b || "").trim();
      const reason = typeof args.reason === "string" ? args.reason.trim().slice(0, 140) : "";
      if (!nameA || !nameB || nameA === nameB) {
        return JSON.stringify({ ok: false, error: "需要两位不同的学生姓名" });
      }
      const all = await listWslhStudents(token, ctx.classId);
      const resA = matchStudentsByNames(all, [nameA]);
      const resB = matchStudentsByNames(all, [nameB]);
      if (resA.matched.length !== 1 || resB.matched.length !== 1) {
        return JSON.stringify({
          ok: false,
          error: `换座学生核对未唯一匹配（${nameA} / ${nameB}），请核对全名后再试`,
        });
      }
      const stuA = resA.matched[0];
      const stuB = resB.matched[0];
      if (stuA.id === stuB.id) {
        return JSON.stringify({ ok: false, error: "不能与同一名学生互换座位" });
      }
      return wrapProposal({
        kind: "seat_swap",
        title: `互换座位 · ${stuA.name} ⇄ ${stuB.name}`,
        summary: reason || `互换 ${stuA.name} 与 ${stuB.name} 在 ${ctx.className} 的当前座号`,
        classId: ctx.classId,
        className: ctx.className,
        payload: {
          studentIdA: stuA.id,
          studentIdB: stuB.id,
          nameA: stuA.name,
          nameB: stuB.name,
          ...(reason ? { reason } : {}),
        },
      });
    }

    return JSON.stringify({ ok: false, error: `未知万事留痕工具: ${params.name}` });
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: err instanceof Error ? err.message : "调用万事留痕班务网关失败",
    });
  }
}
