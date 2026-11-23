// Ephemeral Headteacher-helper (万事留痕) Bridge for EduPi Cloud Harness
// Red Line 4 Security Guarantee:
// - The session token arrives strictly via HTTPS header `x-wslh-session-token` in-memory per turn.
// - It is NEVER written to Supabase DB, NEVER returned in responses, and NEVER logged.
// - Read-only tools query CloudBase gateway directly using native channel `X-Wslh-Client: edupi-ios`.
// - Sensitive write tools NEVER mutate CloudBase server-side; they validate entities read-only
//   and return a structured `edupi-action` proposal card for explicit human confirmation on iOS.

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
    name: "wslh_propose_behavior_points",
    label: "起草行为积分变更提案",
    mode: "propose_write",
    category: "确认后写入",
    description: "核对学生与分值后生成确认卡片，需老师在手机端点击确认才写入万事留痕",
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

async function callWslhGateway(
  token: string,
  path: string,
  opts: { method?: "GET" | "POST"; body?: Record<string, unknown> } = {},
): Promise<unknown> {
  const res = await fetch(`${WSLH_GATEWAY_BASE}${path}`, {
    method: opts.method || (opts.body ? "POST" : "GET"),
    headers: {
      Accept: "application/json",
      "X-Wslh-Client": WSLH_CLIENT_ID,
      Authorization: `Bearer ${token}`,
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
    },
    ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
    signal: AbortSignal.timeout(18_000),
  });
  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const errMsg =
      (typeof parsed?.error === "string" && parsed.error) ||
      (typeof parsed?.message === "string" && parsed.message) ||
      `万事留痕网关请求失败 (HTTP ${res.status})`;
    throw new Error(errMsg);
  }
  return parsed ?? {};
}

async function callApiCore<T = Record<string, unknown>>(
  token: string,
  action: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const raw = (await callWslhGateway(token, "/api/cloud-function", {
    method: "POST",
    body: {
      name: "apiCore",
      data: { action, params },
    },
  })) as { ok?: boolean; result?: { code?: number; data?: T; msg?: string; message?: string }; error?: string };

  const result = raw?.result;
  if (!result || typeof result !== "object") {
    throw new Error(raw?.error || "万事留痕服务未返回有效数据");
  }
  if (typeof result.code === "number" && result.code !== 0) {
    throw new Error(result.msg || result.message || `班务请求失败 (${result.code})`);
  }
  return (result.data ?? {}) as T;
}

async function resolveWslhContext(token: string): Promise<WslhContextSummary> {
  const raw = (await callWslhGateway(token, "/api/cloud-function", {
    method: "POST",
    body: { name: "authContext", data: {} },
  })) as { result?: { data?: Record<string, unknown> } & Record<string, unknown> };
  const ctx = (raw?.result?.data || raw?.result || {}) as Record<string, unknown>;
  const classId = String(ctx.classId || "").trim();
  const className = String(ctx.className || "").trim() || "当前班级";
  const teacherName = String(ctx.teacherName || "").trim() || "班主任";
  if (!classId) {
    throw new Error("万事留痕账号当前未选定活动班级，请先在手机端万事留痕设置中选择班级");
  }
  return { classId, className, teacherName };
}

async function listWslhStudents(token: string, classId: string): Promise<WslhStudentBrief[]> {
  const res = await callApiCore<{ list?: Array<Record<string, unknown>>; students?: Array<Record<string, unknown>> }>(
    token,
    "students.list",
    { classId },
  );
  const rawList = Array.isArray(res) ? res : (res.list || res.students || []);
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

function wrapProposal(proposal: {
  kind: "behavior_points" | "quick_note" | "followup" | "risk_record" | "notice_task";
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
        description: "【万事留痕只读】按学生姓名查询该生在万事留痕的综合班务档案（行为总分、考勤异常、作业缺交、风险台账、随手留痕与表扬）。",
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
            behavior_label: { type: "string", description: "行为项名称，如：课堂积极发言 / 作业未交" },
            points: { type: "number", description: "正数加分，负数扣分，如 2 或 -1" },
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
      const [dashboard, students, risks] = await Promise.all([
        callApiCore<Record<string, unknown>>(token, "dashboard.get", { classId: ctx.classId }),
        listWslhStudents(token, ctx.classId),
        callApiCore<{ list?: Array<Record<string, unknown>> }>(token, "risk.list", {
          classId: ctx.classId,
        }).catch(() => ({ list: [] })),
      ]);
      const riskList = Array.isArray(risks) ? risks : (risks.list || []);
      const openRisks = riskList.filter((r) => r.status !== "closed");
      return JSON.stringify({
        ok: true,
        classId: ctx.classId,
        className: ctx.className,
        teacherName: ctx.teacherName,
        studentCount: students.length,
        dashboard,
        activeRiskCount: openRisks.length,
      });
    }

    if (params.name === "wslh_attendance_query") {
      const date = typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.date.trim())
        ? args.date.trim()
        : todayBeijingIso();
      const bjHour = (new Date().getUTCHours() + 8) % 24;
      const slot = args.slot === "am" || args.slot === "pm" ? args.slot : bjHour < 12 ? "am" : "pm";
      const data = await callApiCore<Record<string, unknown>>(token, "attendance.get", {
        classId: ctx.classId,
        date,
        slot,
      });
      return JSON.stringify({ ok: true, className: ctx.className, date, slot, attendance: data });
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
        callApiCore<Record<string, unknown>>(token, "behavior.list", {
          classId: ctx.classId,
          ...(studentId ? { studentId } : {}),
          limit,
        }),
      ]);
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        summary,
        recentRecords: Array.isArray(list) ? list.slice(0, limit) : ((list.list || list.records || []) as unknown[]).slice(0, limit),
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
        dossier: profile,
      });
    }

    if (params.name === "wslh_homework_and_tasks") {
      const [homeworks, tasks] = await Promise.all([
        callApiCore<Record<string, unknown>>(token, "homework.list", { classId: ctx.classId }),
        callApiCore<Record<string, unknown>>(token, "task.list", { classId: ctx.classId, filter: "all" }),
      ]);
      const hwArr = Array.isArray(homeworks) ? homeworks : ((homeworks.list || homeworks.records || []) as unknown[]);
      const taskArr = Array.isArray(tasks) ? tasks : ((tasks.list || tasks.tasks || []) as unknown[]);
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        homeworks: hwArr.slice(0, 12),
        classTasks: taskArr.slice(0, 12),
      });
    }

    if (params.name === "wslh_risks_and_followups") {
      const [risks, followups] = await Promise.all([
        callApiCore<Record<string, unknown>>(token, "risk.list", { classId: ctx.classId }),
        callApiCore<Record<string, unknown>>(token, "followup.list", { classId: ctx.classId, status: "open" }),
      ]);
      const riskArr = Array.isArray(risks) ? risks : ((risks.list || []) as unknown[]);
      const fuArr = Array.isArray(followups) ? followups : ((followups.list || []) as unknown[]);
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        risks: riskArr.slice(0, 15),
        openFollowups: fuArr.slice(0, 15),
      });
    }

    if (params.name === "wslh_notes_and_recordings") {
      const [moments, recordings] = await Promise.all([
        callApiCore<Record<string, unknown>>(token, "moments.list", { classId: ctx.classId }),
        callWslhGateway(token, "/api/mobile/recordings", { method: "GET" }).catch(() => ({ items: [] })),
      ]);
      const momArr = Array.isArray(moments) ? moments : ((moments.list || []) as unknown[]);
      const recObj = recordings as { items?: unknown[] };
      return JSON.stringify({
        ok: true,
        className: ctx.className,
        moments: momArr.slice(0, 12),
        recordings: Array.isArray(recObj?.items) ? recObj.items.slice(0, 8) : [],
      });
    }

    // === 5 Human-in-the-Loop Proposal Tools (STRICTLY NO SERVER-SIDE WRITE) ===

    if (params.name === "wslh_propose_behavior_points") {
      const rawNames = Array.isArray(args.student_names)
        ? args.student_names.map((n) => String(n).trim()).filter(Boolean)
        : [];
      const behaviorLabel = String(args.behavior_label || "").trim();
      const points = Number(args.points);
      const fact = typeof args.fact === "string" ? args.fact.trim() : "";
      const occurredAt =
        typeof args.occurred_at === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(args.occurred_at.trim())
          ? args.occurred_at.trim()
          : todayBeijingIso();

      if (rawNames.length === 0 || !behaviorLabel || !Number.isFinite(points) || points === 0) {
        return JSON.stringify({ ok: false, error: "需要学生姓名列表、行为项与非零分值" });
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
          behaviorKey: points > 0 ? "ai_positive" : "ai_negative",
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

      const riskRes = await callApiCore<{ list?: Array<Record<string, unknown>> }>(token, "risk.list", {
        classId: ctx.classId,
      });
      const riskArr = Array.isArray(riskRes) ? riskRes : (riskRes.list || []);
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

    return JSON.stringify({ ok: false, error: `未知万事留痕工具: ${params.name}` });
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: err instanceof Error ? err.message : "调用万事留痕班务网关失败",
    });
  }
}
