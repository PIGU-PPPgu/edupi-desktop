// M72: EduPi True L5 Morning Ready Desk & Unattended Real-File Pre-Production Engine
// Aggregates 4 real sources (DingTalk, Fixed Weekly Timetable, Zhixuewang Snapshots, Desktop Watched Folders),
// applies a strict Anti-Noise Value Gate (zero fluff, zero greetings, zero empty reminders),
// and pre-produces real downloadable files (true XeLaTeX PDF / native Word OMML / Excel) before work hours.

import {
  callDocStudio,
  callDocStudioStream,
  normalizeDocumentTemplateSpec,
  resolveMatchingDocumentTemplate,
  type WorkspaceSkillRow,
} from "./harness.ts";
import { getBeijingNowParts, type CloudLlmConfigLike } from "./l4-engine.ts";
import {
  evaluateCentralPushGovernor,
  formatPeriodClockHHMM,
} from "./notification-governor.ts";
import type { AdminDb } from "./l4-perception.ts";
import {
  buildL5SignalActionKit,
  type L5ActionKit,
} from "./l5-action-kits.ts";
import {
  appendUniqueStrings,
  extractDismissedBriefState,
  extractTimelineSignalId,
  isHandledDeliverableStatus,
  isHandledSignalStatus,
  mergePreservedDeliverablesForBuild,
  reconcileL5BriefView,
  resolveLegacyAlertSignalId,
  stableBriefHash,
} from "./l5-brief-filters.ts";
import {
  fetchWorkspaceSourceHealthCloud,
  type SourceHealthSummary,
} from "./source-health.ts";
import {
  applyTempScheduleOverrides,
  extractTimetableSlotsFromEducationRows,
  loadTempScheduleOverridesFromDb,
} from "./temp-schedule-override.ts";

export type L5SourceKind = "dingtalk" | "timetable" | "zhixue" | "desktop_folder" | "manual_clip";
export type L5ActionKind = "submit_file" | "class_prep" | "exam_review" | "followup";
export type L5DeliverableFormat = "latex_pdf" | "word_docx" | "xlsx" | "pptx";
export type L5DeliverableStatus = "ready" | "downloaded" | "tweaking" | "submitted" | "skipped";

export interface L5SignalInput {
  source_kind: L5SourceKind;
  source_ref?: string;
  title: string;
  summary?: string;
  due_date?: string | null;
  due_time?: string | null;
  priority?: number;
  action_kind?: L5ActionKind;
  deliverable_format?: L5DeliverableFormat;
  raw_context?: Record<string, unknown>;
}

export interface L5SignalRow {
  signal_id: string;
  workspace_id: string;
  source_kind: L5SourceKind;
  source_ref: string;
  title: string;
  summary: string;
  due_date: string | null;
  due_time: string | null;
  priority: number;
  action_kind: L5ActionKind;
  deliverable_format: L5DeliverableFormat;
  raw_context_json: Record<string, unknown>;
  status: "pending" | "producing" | "ready" | "dismissed" | "done";
  created_at: string;
  updated_at: string;
}

export interface L5TimelineItem {
  id: string;
  time_label: string;
  title: string;
  tag: string;
  kind: "class" | "deadline" | "meeting";
  source_kind: L5SourceKind;
  urgent: boolean;
}

export interface L5ReadyDeliverable {
  item_id: string;
  dedupe_key: string;
  signal_id: string | null;
  source_kind: L5SourceKind;
  source_badge: string;
  urgency_tag: string;
  title: string;
  why_now: string;
  action_kind: L5ActionKind;
  deliverable_format: L5DeliverableFormat;
  artifact_id: string | null;
  material_id: string | null;
  storage_path: string;
  file_name: string;
  file_kind: "pdf" | "word" | "excel" | "ppt";
  size_bytes: number;
  page_count: number | null;
  engine: "xelatex" | "docx_omml" | "xlsx" | "pptx";
  workflow_summary: string;
  status: L5DeliverableStatus;
  tweak_hint: string;
  updated_at: string;
  /** Hydrated dynamically on GET with fresh 1h signed URL */
  download_url?: string | null;
}

export interface L5HighValueAlert {
  id: string;
  signal_id?: string | null;
  dedupe_key?: string;
  status?: "open" | "done" | "dismissed";
  source_kind: L5SourceKind;
  source_badge: string;
  urgency_tag: string;
  title: string;
  fact: string;
  action_label: string;
  action_prompt: string;
  action_kit?: L5ActionKit;
}

export interface L5DeskSettings {
  workspace_id: string;
  enabled: boolean;
  morning_push_time: string;
  preproduce_time: string;
  daily_max_files: number;
  strict_no_noise: boolean;
  sources_enabled: {
    dingtalk: boolean;
    timetable: boolean;
    zhixue: boolean;
    desktop_folder: boolean;
  };
  last_dingtalk_sync_at: string | null;
  last_desktop_sync_at: string | null;
}

export interface L5MorningBrief {
  brief_id: string;
  workspace_id: string;
  brief_date: string;
  headline: string;
  timeline: L5TimelineItem[];
  deliverables: L5ReadyDeliverable[];
  alerts: L5HighValueAlert[];
  sources: {
    dingtalk_signals: number;
    timetable_today_slots: number;
    zhixue_synced_at: string | null;
    zhixue_weak_count: number;
    desktop_folder_signals: number;
    last_dingtalk_sync_at: string | null;
    last_desktop_sync_at: string | null;
  };
  pushed_at: string | null;
  generated_at: string;
  updated_at: string;
}

// ============================================================================
// 1. Strict Anti-Noise Filter (Zero Fluff / Zero Generic Reminders)
// ============================================================================

const NOISE_PATTERNS = [
  /祝(?:您|各位|大家|老师).{0,16}(?:愉快|顺利|安康|幸福|开心|好心情|周末|假期)/u,
  /(?:记得|别忘了|温馨提示|贴心提醒).{0,12}(?:喝水|保暖|添衣|带伞|休息|早点睡|注意安全)/u,
  /(?:早上好|早安|晚安|辛苦了|加油|元气满满|新的一天)/u,
  /^(?:(?:收到|好的|好哒|明白|谢谢老师|谢谢大家|谢谢|辛苦啦|辛苦了|辛苦|点赞|赞|棒|OK|ok|已读|了解|感谢|\+1|1)[!！。.\s，,～~]*)+$/u,
  /^(?:暂无异常|一切正常|今日无安排|没有需要处理)/u,
];

const HARD_ACTION_KEYWORDS =
  /(?:提交|上交|报送|截稿|截止|汇总|填写|上传|交表|质量分析|分析报告|教学计划|工作总结|教案|学案|导学案|作业|练习|试卷|小测|讲评|错题|公开课|推门听课|听评课|教研|备课组|班会|家长会|成绩|模板|表单|表格|汇报|材料|方案|Proposal|申请)/iu;

const SOURCE_BADGES: Record<L5SourceKind, string> = {
  dingtalk: "钉钉",
  timetable: "课表",
  zhixue: "智学网",
  desktop_folder: "电脑文件夹",
  manual_clip: "手动记下",
};

const PERIOD_CLOCKS: Record<number, string> = {
  1: formatPeriodClockHHMM(1),
  2: formatPeriodClockHHMM(2),
  3: formatPeriodClockHHMM(3),
  4: formatPeriodClockHHMM(4),
  5: formatPeriodClockHHMM(5),
  6: formatPeriodClockHHMM(6),
  7: formatPeriodClockHHMM(7),
  8: formatPeriodClockHHMM(8),
  9: formatPeriodClockHHMM(9),
  10: formatPeriodClockHHMM(10),
};

function stableKeyHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function diffDaysIso(targetIso: string | null | undefined, baseIso: string): number | null {
  if (!targetIso || !/^\d{4}-\d{2}-\d{2}$/u.test(targetIso)) return null;
  const t1 = Date.parse(`${targetIso}T00:00:00Z`);
  const t0 = Date.parse(`${baseIso}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t0)) return null;
  return Math.round((t1 - t0) / 86_400_000);
}

export function extractDeadlineFromChineseText(text: string, todayIso: string): { due_date: string | null; due_time: string | null } {
  const clean = (text || "").trim();
  let dueDate: string | null = null;
  let dueTime: string | null = null;

  const isoMatch = clean.match(/\b(202\d-\d{1,2}-\d{1,2})\b/u);
  if (isoMatch) {
    const [y, m, d] = isoMatch[1].split("-").map((x) => x.padStart(2, "0"));
    dueDate = `${y}-${m}-${d}`;
  } else {
    const cnDate = clean.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/u);
    if (cnDate) {
      const y = todayIso.slice(0, 4);
      dueDate = `${y}-${cnDate[1].padStart(2, "0")}-${cnDate[2].padStart(2, "0")}`;
    } else if (/今天|今日|今晚|当天/u.test(clean)) {
      dueDate = todayIso;
    } else if (/明天|明日|明早/u.test(clean)) {
      dueDate = addDaysIso(todayIso, 1);
    } else if (/后天/u.test(clean)) {
      dueDate = addDaysIso(todayIso, 2);
    } else {
      const wkMatch = clean.match(/(?:本?周|星期)([一二三四五六日天])/u);
      if (wkMatch) {
        const map: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
        const targetWd = map[wkMatch[1]];
        const curJsDay = new Date(`${todayIso}T00:00:00Z`).getUTCDay();
        const curWd = curJsDay === 0 ? 7 : curJsDay;
        const delta = targetWd >= curWd ? targetWd - curWd : 7 - curWd + targetWd;
        dueDate = addDaysIso(todayIso, delta);
      }
    }
  }

  const timeMatch = clean.match(/(上午|下午|晚上)?\s*(\d{1,2})\s*[:：点时]\s*(\d{0,2})/u);
  if (timeMatch) {
    let hh = Number.parseInt(timeMatch[2], 10);
    const mm = timeMatch[3] ? Number.parseInt(timeMatch[3], 10) : 0;
    const period = timeMatch[1] || "";
    if ((period === "下午" || period === "晚上") && hh >= 1 && hh <= 11) {
      hh += 12;
    }
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      dueTime = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    }
  } else if (/下班前|放学前/u.test(clean)) {
    dueTime = "17:30";
  } else if (/中午前/u.test(clean)) {
    dueTime = "12:00";
  }

  return { due_date: dueDate, due_time: dueTime };
}

export function inferFormatAndActionFromSignal(title: string, summary: string, sourceKind: L5SourceKind): {
  action_kind: L5ActionKind;
  deliverable_format: L5DeliverableFormat;
} {
  const joined = `${title} ${summary}`;
  if (/(?:成绩表|统计表|汇总表|名单|台账|考勤表|值日表|excel|xlsx)/iu.test(joined)) {
    return { action_kind: "submit_file", deliverable_format: "xlsx" };
  }
  if (/(?:课件|ppt|pptx|演示文稿)/iu.test(joined)) {
    return { action_kind: "class_prep", deliverable_format: "pptx" };
  }
  if (/(?:学案|导学案|作业|练习|题单|试卷|小测|限时训练|错题|重练|讲评卷)/u.test(joined)) {
    return {
      action_kind: /(?:错题|重练|讲评)/u.test(joined) ? "exam_review" : "class_prep",
      deliverable_format: /(?:word|docx|可编辑)/iu.test(joined) ? "word_docx" : "latex_pdf",
    };
  }
  if (/(?:质量分析|总结|计划|方案|汇报|教案|教学设计|教研|班会|申请|表|材料|交|提交|报送|word|docx|Proposal)/iu.test(joined)) {
    return { action_kind: "submit_file", deliverable_format: "word_docx" };
  }
  if (sourceKind === "timetable") {
    return { action_kind: "class_prep", deliverable_format: "latex_pdf" };
  }
  if (sourceKind === "zhixue") {
    return { action_kind: "exam_review", deliverable_format: "latex_pdf" };
  }
  return { action_kind: "submit_file", deliverable_format: "word_docx" };
}

/**
 * Strict Anti-Noise Value Gate:
 * Returns { pass: false, reason } for ANY greetings, generic reminders, or zero-anchor chatter.
 */
export function evaluateHighSignalFilter(
  sig: L5SignalInput,
  todayIso: string,
): { pass: boolean; reason: string; priority: number } {
  const title = (sig.title || "").trim();
  const summary = (sig.summary || "").trim();
  const combined = `${title} ${summary}`.trim();

  if (title.length < 3) {
    return { pass: false, reason: "内容太短，暂时没有具体事项", priority: 0 };
  }
  for (const pat of NOISE_PATTERNS) {
    if (pat.test(title) || (summary.length > 0 && summary.length < 40 && pat.test(summary))) {
      return { pass: false, reason: "这条是普通问候，已自动略过", priority: 0 };
    }
  }

  const daysLeft = diffDaysIso(sig.due_date, todayIso);
  const hasHardDeadline = daysLeft !== null && daysLeft >= -1 && daysLeft <= 4;
  const hasActionWord = HARD_ACTION_KEYWORDS.test(combined);
  const isManualClip = sig.source_kind === "manual_clip";
  const isTimetable = sig.source_kind === "timetable";
  const isZhixue = sig.source_kind === "zhixue";

  if (!hasHardDeadline && !hasActionWord && !isManualClip && !isTimetable && !isZhixue) {
    return { pass: false, reason: "没有明确的截止时间或文件要求，已自动略过", priority: 0 };
  }
  if (daysLeft !== null && daysLeft < -3) {
    return { pass: false, reason: "已过期超过 3 天", priority: 0 };
  }

  let priority = typeof sig.priority === "number" ? sig.priority : 65;
  if (daysLeft === 0) priority = Math.max(priority, 95);
  else if (daysLeft === 1) priority = Math.max(priority, 86);
  else if (daysLeft === -1) priority = Math.max(priority, 92);
  else if (hasActionWord) priority = Math.max(priority, 74);

  return { pass: true, reason: "需要处理", priority: Math.min(100, Math.max(10, priority)) };
}

async function draftStructuredProseMarkdown(params: {
  cloudCfg: CloudLlmConfigLike;
  title: string;
  requestPrompt: string;
  referenceMaterial?: string;
  templateContent?: string;
}): Promise<string> {
  const { cloudCfg, title, requestPrompt, referenceMaterial, templateContent } = params;
  const baseUrl = cloudCfg.baseUrl.replace(/\/+$/u, "");
  const modelsToTry = Array.from(
    new Set([cloudCfg.modelId, cloudCfg.fallbackModelId].filter((m): m is string => Boolean(m && m.trim()))),
  );
  const sysPrompt = [
    "你是资深中小学教研与教学秘书，擅长起草拿来微调 2 分钟即可直接上交教务处/备课组的正式学校 Word 文档。",
    "输出要求：",
    "1. 直接输出结构化 Markdown 正文（以 ## 一、... / ## 二、... 分节，包含清晰的 Markdown 数据/措施对照表与要点条目），不要寒暄废话，不要解释过程，不要用 ```markdown 围栏包裹。",
    "2. 内容具体务实、贴合一线教学场景，达到 85% 以上完成度；需要老师结合最新实际核对的数字或人名用「【待核对：...】」清晰标出。",
    "3. 涉及分数、百分率、方程或统计指标时，自然使用标准 $...$ LaTeX 数学记号，系统会自动转为 Word 原生可编辑公式。",
    "4. 严禁出现寒暄祝福或任何第三方教学软件竞品名。",
  ].join("\n");
  const userMsg = [
    `【文档标题】${title}`,
    `【任务要求】\n${requestPrompt}`,
    referenceMaterial ? `【参考学情/背景】\n${referenceMaterial.slice(0, 1200)}` : "",
    templateContent ? `【校本规范/结构参考】\n${templateContent.slice(0, 1000)}` : "",
  ].filter(Boolean).join("\n\n");

  let lastErr: unknown = null;
  for (const modelId of modelsToTry) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 50_000);
      try {
        const body: Record<string, unknown> = {
          model: modelId,
          temperature: 0.3,
          max_tokens: 3200,
          messages: [
            { role: "system", content: sysPrompt },
            { role: "user", content: userMsg },
          ],
        };
        if (/qwen|qianwen|dashscope/iu.test(`${modelId} ${baseUrl}`)) {
          body.enable_thinking = false;
        }
        const resp = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cloudCfg.apiKey}`,
            "User-Agent": "EduPi-L5-MorningDesk/1.0",
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!resp.ok) {
          throw new Error(`LLM HTTP ${resp.status} (${modelId})`);
        }
        const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const md = String(data?.choices?.[0]?.message?.content || "")
          .replace(/^```(?:markdown|md)?\s*/iu, "")
          .replace(/\s*```$/u, "")
          .trim();
        if (md.length >= 120) {
          return md;
        }
        throw new Error(`Draft markdown too short (${md.length} chars)`);
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("起草 Word 正文失败");
}

function stripFluff(text: string, maxLen = 64): string {
  return (text || "")
    .replace(/(?:祝您|祝各位|辛苦了|加油|请注意查收|请提前做好准备|记得多喝水)[！!。.\s]*/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, maxLen);
}

// ============================================================================
// 2. Settings Read / Write
// ============================================================================

export async function readL5DeskSettings(adminDb: AdminDb, workspaceId: string): Promise<L5DeskSettings> {
  const { data } = await adminDb
    .from("l5_desk_settings")
    .select("*")
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  const srcRaw = (data?.sources_enabled_json && typeof data.sources_enabled_json === "object"
    ? data.sources_enabled_json
    : {}) as Record<string, unknown>;

  return {
    workspace_id: workspaceId,
    enabled: data?.enabled !== false,
    morning_push_time: typeof data?.morning_push_time === "string" && /^\d{2}:\d{2}$/u.test(data.morning_push_time)
      ? data.morning_push_time
      : "07:35",
    preproduce_time: typeof data?.preproduce_time === "string" && /^\d{2}:\d{2}$/u.test(data.preproduce_time)
      ? data.preproduce_time
      : "06:15",
    daily_max_files: typeof data?.daily_max_files === "number"
      ? Math.min(6, Math.max(1, Math.round(data.daily_max_files)))
      : 3,
    strict_no_noise: data?.strict_no_noise !== false,
    sources_enabled: {
      dingtalk: srcRaw.dingtalk !== false,
      timetable: srcRaw.timetable !== false,
      zhixue: srcRaw.zhixue !== false,
      desktop_folder: srcRaw.desktop_folder !== false,
    },
    last_dingtalk_sync_at: typeof data?.last_dingtalk_sync_at === "string" ? data.last_dingtalk_sync_at : null,
    last_desktop_sync_at: typeof data?.last_desktop_sync_at === "string" ? data.last_desktop_sync_at : null,
  };
}

export async function saveL5DeskSettings(
  adminDb: AdminDb,
  workspaceId: string,
  patch: Partial<{
    enabled: boolean;
    morning_push_time: string;
    preproduce_time: string;
    daily_max_files: number;
    strict_no_noise: boolean;
    sources_enabled: Partial<L5DeskSettings["sources_enabled"]>;
    last_dingtalk_sync_at: string;
    last_desktop_sync_at: string;
  }>,
): Promise<L5DeskSettings> {
  const cur = await readL5DeskSettings(adminDb, workspaceId);
  const next: L5DeskSettings = {
    ...cur,
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
    morning_push_time:
      typeof patch.morning_push_time === "string" && /^\d{2}:\d{2}$/u.test(patch.morning_push_time)
        ? patch.morning_push_time
        : cur.morning_push_time,
    preproduce_time:
      typeof patch.preproduce_time === "string" && /^\d{2}:\d{2}$/u.test(patch.preproduce_time)
        ? patch.preproduce_time
        : cur.preproduce_time,
    daily_max_files:
      typeof patch.daily_max_files === "number"
        ? Math.min(6, Math.max(1, Math.round(patch.daily_max_files)))
        : cur.daily_max_files,
    strict_no_noise: typeof patch.strict_no_noise === "boolean" ? patch.strict_no_noise : cur.strict_no_noise,
    sources_enabled: {
      ...cur.sources_enabled,
      ...(patch.sources_enabled || {}),
    },
    last_dingtalk_sync_at: patch.last_dingtalk_sync_at ?? cur.last_dingtalk_sync_at,
    last_desktop_sync_at: patch.last_desktop_sync_at ?? cur.last_desktop_sync_at,
  };

  await adminDb.from("l5_desk_settings").upsert(
    {
      workspace_id: workspaceId,
      enabled: next.enabled,
      morning_push_time: next.morning_push_time,
      preproduce_time: next.preproduce_time,
      daily_max_files: next.daily_max_files,
      strict_no_noise: next.strict_no_noise,
      sources_enabled_json: next.sources_enabled,
      last_dingtalk_sync_at: next.last_dingtalk_sync_at,
      last_desktop_sync_at: next.last_desktop_sync_at,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "workspace_id" },
  );
  return next;
}

// ============================================================================
// 3. Multi-Source Signal Ingestion (DingTalk / Desktop Folders / Manual Clip)
// ============================================================================

export async function ingestL5Signals(params: {
  adminDb: AdminDb;
  workspaceId: string;
  signals: L5SignalInput[];
  markSourceSynced?: "dingtalk" | "desktop_folder" | "both";
}): Promise<{
  accepted: number;
  filtered_noise: number;
  rejected_reasons: Array<{ title: string; reason: string }>;
  rows: L5SignalRow[];
}> {
  const { adminDb, workspaceId, signals } = params;
  const bj = getBeijingNowParts();
  const acceptedRows: L5SignalRow[] = [];
  const rejectedReasons: Array<{ title: string; reason: string }> = [];

  for (const rawSig of signals.slice(0, 40)) {
    const sourceKind: L5SourceKind = (
      ["dingtalk", "timetable", "zhixue", "desktop_folder", "manual_clip"].includes(rawSig.source_kind)
        ? rawSig.source_kind
        : "manual_clip"
    ) as L5SourceKind;
    const cleanTitle = stripFluff(rawSig.title || "", 120);
    const cleanSummary = stripFluff(rawSig.summary || "", 420);
    const parsedDue = extractDeadlineFromChineseText(`${cleanTitle} ${cleanSummary}`, bj.isoDate);
    const dueDate = rawSig.due_date ?? parsedDue.due_date;
    const dueTime = rawSig.due_time ?? parsedDue.due_time;

    const gate = evaluateHighSignalFilter(
      { ...rawSig, source_kind: sourceKind, title: cleanTitle, summary: cleanSummary, due_date: dueDate, due_time: dueTime },
      bj.isoDate,
    );
    if (!gate.pass) {
      rejectedReasons.push({ title: cleanTitle.slice(0, 40) || "(空)", reason: gate.reason });
      continue;
    }

    const inferred = inferFormatAndActionFromSignal(cleanTitle, cleanSummary, sourceKind);
    const sourceRef = (rawSig.source_ref || `${sourceKind}:${stableKeyHash(`${cleanTitle}|${dueDate || ""}`)}`).slice(0, 160);
    const signalId = `l5sig-${stableKeyHash(`${workspaceId}|${sourceKind}|${sourceRef}`)}`;

    const rowPayload = {
      signal_id: signalId,
      workspace_id: workspaceId,
      source_kind: sourceKind,
      source_ref: sourceRef,
      title: cleanTitle,
      summary: cleanSummary,
      due_date: dueDate,
      due_time: dueTime,
      priority: gate.priority,
      action_kind: rawSig.action_kind || inferred.action_kind,
      deliverable_format: rawSig.deliverable_format || inferred.deliverable_format,
      raw_context_json: rawSig.raw_context && typeof rawSig.raw_context === "object" ? rawSig.raw_context : {},
      updated_at: bj.nowIso,
    };

    const { data: existingSig } = await adminDb
      .from("l5_signal_inbox")
      .select("signal_id,status")
      .eq("workspace_id", workspaceId)
      .eq("source_kind", sourceKind)
      .eq("source_ref", sourceRef)
      .maybeSingle();
    if (existingSig && isHandledSignalStatus(String(existingSig.status || ""))) {
      rejectedReasons.push({ title: cleanTitle.slice(0, 40) || "(空)", reason: "already_handled" });
      continue;
    }

    const { data: upserted, error: upsErr } = await adminDb
      .from("l5_signal_inbox")
      .upsert(rowPayload, { onConflict: "workspace_id,source_kind,source_ref" })
      .select("*")
      .maybeSingle();

    if (upsErr) {
      throw new Error(`写入 L5 信号失败：${upsErr.message}`);
    }
    if (upserted) {
      acceptedRows.push(upserted as L5SignalRow);
    }
  }

  if (params.markSourceSynced === "dingtalk" || params.markSourceSynced === "both") {
    await saveL5DeskSettings(adminDb, workspaceId, { last_dingtalk_sync_at: bj.nowIso });
  }
  if (params.markSourceSynced === "desktop_folder" || params.markSourceSynced === "both") {
    await saveL5DeskSettings(adminDb, workspaceId, { last_desktop_sync_at: bj.nowIso });
  }

  return {
    accepted: acceptedRows.length,
    filtered_noise: rejectedReasons.length,
    rejected_reasons: rejectedReasons.slice(0, 10),
    rows: acceptedRows,
  };
}

// ============================================================================
// 4. Read Current Morning Brief (+ Fresh Signed Download URLs)
// ============================================================================

import { isSafeWorkspaceStorageKey } from "./security-guards.ts";

export type SignUrlFn = (storagePath: string) => Promise<string | null>;

export async function signStoragePathBestEffort(
  storagePath: string,
  signUrlFn?: SignUrlFn,
  workspaceId?: string,
): Promise<string | null> {
  if (!storagePath || !signUrlFn) return null;
  if (workspaceId && !isSafeWorkspaceStorageKey(workspaceId, storagePath)) return null;
  try {
    return await signUrlFn(storagePath);
  } catch {
    return null;
  }
}

export async function getL5MorningDeskState(params: {
  adminDb: AdminDb;
  workspaceId: string;
  briefDate?: string;
  signUrlFn?: SignUrlFn;
}): Promise<{
  settings: L5DeskSettings;
  brief: L5MorningBrief | null;
  pending_signals: Array<L5SignalRow & { action_kit?: L5ActionKit }>;
  source_health: SourceHealthSummary;
}> {
  const { adminDb, workspaceId, signUrlFn } = params;
  const bj = getBeijingNowParts();
  const targetDate = params.briefDate || bj.isoDate;

  const [settings, briefRes, sigsRes, handledSigsRes, sourceHealth] = await Promise.all([
    readL5DeskSettings(adminDb, workspaceId),
    adminDb
      .from("l5_morning_briefs")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("brief_date", targetDate)
      .maybeSingle(),
    adminDb
      .from("l5_signal_inbox")
      .select("*")
      .eq("workspace_id", workspaceId)
      .in("status", ["pending", "producing", "ready"])
      .order("priority", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(50),
    adminDb
      .from("l5_signal_inbox")
      .select("signal_id")
      .eq("workspace_id", workspaceId)
      .in("status", ["done", "dismissed"])
      .order("updated_at", { ascending: false })
      .limit(200),
    fetchWorkspaceSourceHealthCloud(adminDb, workspaceId, bj.nowIso),
  ]);

  const activeSignals = Array.isArray(sigsRes.data) ? (sigsRes.data as L5SignalRow[]) : [];
  const handledSignalIds = new Set<string>(
    (Array.isArray(handledSigsRes.data) ? handledSigsRes.data : [])
      .map((r: { signal_id?: string }) => String(r?.signal_id || "").trim())
      .filter(Boolean),
  );

  const rawBrief = briefRes.data as Record<string, unknown> | null;
  let brief: L5MorningBrief | null = null;

  if (rawBrief) {
    const rawDeliverables = Array.isArray(rawBrief.deliverables_json)
      ? (rawBrief.deliverables_json as L5ReadyDeliverable[])
      : [];
    const rawAlerts = Array.isArray(rawBrief.alerts_json)
      ? (rawBrief.alerts_json as L5HighValueAlert[])
      : [];
    const rawTimeline = Array.isArray(rawBrief.timeline_json)
      ? (rawBrief.timeline_json as L5TimelineItem[])
      : [];
    const src = (rawBrief.sources_json && typeof rawBrief.sources_json === "object"
      ? rawBrief.sources_json
      : {}) as Record<string, unknown>;

    const reconciled = reconcileL5BriefView({
      rawDeliverables,
      rawAlerts,
      rawTimeline,
      rawSources: src,
      handledSignalIds,
      activeSignals,
    });

    const hydratedDeliverables = await Promise.all(
      reconciled.visibleDeliverables.map(async (item) => ({
        ...item,
        download_url: await signStoragePathBestEffort(item.storage_path, signUrlFn, workspaceId),
      })),
    );

    const signalMap = new Map<string, L5SignalRow>(
      activeSignals.map((s) => [s.signal_id, s]),
    );
    const enrichedAlerts: L5HighValueAlert[] = reconciled.visibleAlerts.map((al) => {
      const resolvedSid =
        al.signal_id || resolveLegacyAlertSignalId(al.id, activeSignals) || null;
      const linked = resolvedSid ? signalMap.get(resolvedSid) : undefined;
      return {
        ...al,
        ...(resolvedSid && !al.signal_id ? { signal_id: resolvedSid } : {}),
        action_kit: buildL5SignalActionKit({
          signal_id: linked?.signal_id ?? resolvedSid,
          source_kind: al.source_kind,
          title: linked?.title || al.title,
          summary: linked?.summary || al.fact,
          due_date: linked?.due_date ?? null,
          due_time: linked?.due_time ?? null,
          action_kind: linked?.action_kind ?? null,
          raw_context_json:
            linked?.raw_context_json && typeof linked.raw_context_json === "object"
              ? (linked.raw_context_json as Record<string, unknown>)
              : null,
          todayIso: bj.isoDate,
        }),
      };
    });

    brief = {
      brief_id: String(rawBrief.brief_id || ""),
      workspace_id: workspaceId,
      brief_date: String(rawBrief.brief_date || targetDate),
      headline: reconciled.headline,
      timeline: reconciled.visibleTimeline,
      deliverables: hydratedDeliverables,
      alerts: enrichedAlerts,
      sources: {
        dingtalk_signals: reconciled.dingtalkSignalsCount,
        timetable_today_slots: Number(src.timetable_today_slots || 0),
        zhixue_synced_at: typeof src.zhixue_synced_at === "string" ? src.zhixue_synced_at : null,
        zhixue_weak_count: Number(src.zhixue_weak_count || 0),
        desktop_folder_signals: reconciled.desktopFolderSignalsCount,
        last_dingtalk_sync_at: settings.last_dingtalk_sync_at,
        last_desktop_sync_at: settings.last_desktop_sync_at,
      },
      pushed_at: typeof rawBrief.pushed_at === "string" ? rawBrief.pushed_at : null,
      generated_at: String(rawBrief.generated_at || bj.nowIso),
      updated_at: String(rawBrief.updated_at || bj.nowIso),
    };
  }

  const enrichedPending = activeSignals
    .filter((s) => !handledSignalIds.has(s.signal_id))
    .map((s) => ({
      ...s,
      action_kit: buildL5SignalActionKit({
        signal_id: s.signal_id,
        source_kind: s.source_kind,
        title: s.title,
        summary: s.summary,
        due_date: s.due_date,
        due_time: s.due_time,
        action_kind: s.action_kind,
        raw_context_json:
          s.raw_context_json && typeof s.raw_context_json === "object"
            ? (s.raw_context_json as Record<string, unknown>)
            : null,
        todayIso: bj.isoDate,
      }),
    }));

  return {
    settings,
    brief,
    pending_signals: enrichedPending,
    source_health: sourceHealth,
  };
}

// ============================================================================
// 5. Real Unattended Pre-Work Production Engine (4-Agent PDF / OMML Word / Excel)
// ============================================================================

interface ProductionCandidate {
  dedupe_key: string;
  signal_id: string | null;
  source_kind: L5SourceKind;
  urgency_tag: string;
  priority: number;
  title: string;
  why_now: string;
  action_kind: L5ActionKind;
  deliverable_format: L5DeliverableFormat;
  template_category: "study_guide" | "homework" | "exam" | "lesson_plan" | "research";
  request_prompt: string;
  reference_material: string;
  subject: string;
  class_name: string | null;
  tweak_hint: string;
}

function formatClassLabel(raw: string | null | undefined, fallback = "703班"): string {
  const s = (raw || "").trim();
  if (!s) return fallback;
  return s.endsWith("班") ? s : `${s}班`;
}

function summarizeZhixueContext(snapshots: Array<Record<string, unknown>>): {
  syncedAt: string | null;
  weakPoints: string[];
  summaryText: string;
  latestClassName: string | null;
  avgRate: number | null;
} {
  if (!snapshots.length) {
    return { syncedAt: null, weakPoints: [], summaryText: "", latestClassName: null, avgRate: null };
  }
  const latest = snapshots[0];
  const clsName = typeof latest.class_name === "string" ? latest.class_name.trim() || null : null;
  const avgRate = typeof latest.avg_score_rate === "number" ? latest.avg_score_rate : null;
  const weakRaw = Array.isArray(latest.weak_points_json) ? latest.weak_points_json : [];
  const weakPoints: string[] = [];
  const seen = new Set<string>();
  for (const w of weakRaw.slice(0, 8)) {
    if (typeof w === "string" && w.trim()) {
      const k = w.trim();
      if (!seen.has(k)) {
        seen.add(k);
        weakPoints.push(k);
      }
    } else if (w && typeof w === "object") {
      const obj = w as Record<string, unknown>;
      const nm = String(obj.title || obj.knowledge_name || obj.name || obj.topic || "").trim();
      const errRate = obj.errorRate ?? obj.error_rate;
      const scoreRate = obj.avgScoreRate ?? obj.score_rate ?? obj.mastery_rate;
      if (nm && !seen.has(nm)) {
        seen.add(nm);
        if (typeof errRate === "number" && Number.isFinite(errRate)) {
          weakPoints.push(`${nm}（错误率${Math.round(errRate)}%）`);
        } else if (typeof scoreRate === "number" && Number.isFinite(scoreRate)) {
          weakPoints.push(`${nm}（得分率${Math.round(scoreRate <= 1 ? scoreRate * 100 : scoreRate)}%）`);
        } else {
          weakPoints.push(nm);
        }
      }
    }
  }
  const repRaw = Array.isArray(latest.reports_json) ? latest.reports_json : [];
  const repTitles = repRaw
    .slice(0, 3)
    .map((r) => (r && typeof r === "object" ? String((r as Record<string, unknown>).title || (r as Record<string, unknown>).name || "").trim() : ""))
    .filter(Boolean);

  const pieces: string[] = [];
  if (clsName) pieces.push(`班级：${clsName}`);
  if (avgRate !== null) pieces.push(`近期均分率：${Math.round(avgRate <= 1 ? avgRate * 100 : avgRate)}%`);
  if (repTitles.length > 0) pieces.push(`最近作业/测验：${repTitles.join("、")}`);
  if (weakPoints.length > 0) pieces.push(`高频薄弱点：${weakPoints.slice(0, 4).join("、")}`);

  return {
    syncedAt: typeof latest.synced_at === "string" ? latest.synced_at : null,
    weakPoints,
    summaryText: pieces.join("；"),
    latestClassName: clsName,
    avgRate,
  };
}

export async function buildAndProduceL5MorningDesk(params: {
  adminDb: AdminDb;
  workspaceId: string;
  cloudCfg: CloudLlmConfigLike | null;
  visionCfg?: { baseUrl: string; apiKey: string; modelId: string } | null;
  signUrlFn?: SignUrlFn;
  produceFiles?: boolean;
  maxFilesOverride?: number;
  forceRebuild?: boolean;
  sendPush?: boolean;
  sendPushFn?: (title: string, body: string, data: Record<string, unknown>) => Promise<number>;
}): Promise<{
  brief: L5MorningBrief;
  produced_now: number;
  pushed_devices: number;
}> {
  const { adminDb, workspaceId, cloudCfg, signUrlFn } = params;
  const nowMs = Date.now();
  const bj = getBeijingNowParts(nowMs);
  const todayIso = bj.isoDate;
  const tomorrowIso = addDaysIso(todayIso, 1);

  const [
    settings,
    existingBriefRes,
    signalsRes,
    inputsRes,
    tasksRes,
    zhixueRes,
    templatesRes,
    recentMsgsRes,
    handledSigsRes,
    tempOverridesState,
  ] = await Promise.all([
    readL5DeskSettings(adminDb, workspaceId),
    adminDb
      .from("l5_morning_briefs")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("brief_date", todayIso)
      .maybeSingle(),
    adminDb
      .from("l5_signal_inbox")
      .select("*")
      .eq("workspace_id", workspaceId)
      .in("status", ["pending", "producing", "ready"])
      .order("priority", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(30),
    adminDb
      .from("education_inputs")
      .select("input_id,input_kind,payload")
      .eq("workspace_id", workspaceId)
      .in("input_kind", ["timetable", "calendar"])
      .is("deleted_at", null)
      .limit(80),
    adminDb
      .from("tasks")
      .select("task_id,title,stage,due_date,note,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .in("stage", ["todo", "progress", "review"])
      .order("updated_at", { ascending: false })
      .limit(25),
    adminDb
      .from("zhixue_snapshots")
      .select("class_name,subject_name,avg_score_rate,reports_json,weak_points_json,synced_at")
      .eq("workspace_id", workspaceId)
      .order("synced_at", { ascending: false })
      .limit(3),
    adminDb
      .from("workspace_skills")
      .select("skill_id,name,description,content,source,enabled,skill_kind,template_category,is_default_template,template_spec_json,source_storage_path,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("skill_kind", "document_template")
      .eq("enabled", true)
      .order("is_default_template", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(20),
    adminDb
      .from("chat_messages")
      .select("role,content,created_at")
      .eq("workspace_id", workspaceId)
      .eq("role", "user")
      .order("created_at", { ascending: false })
      .limit(8),
    adminDb
      .from("l5_signal_inbox")
      .select("signal_id")
      .eq("workspace_id", workspaceId)
      .in("status", ["done", "dismissed"])
      .order("updated_at", { ascending: false })
      .limit(200),
    loadTempScheduleOverridesFromDb(adminDb, workspaceId, nowMs),
  ]);

  const handledSignalIds = new Set<string>(
    (Array.isArray(handledSigsRes.data) ? handledSigsRes.data : [])
      .map((r: { signal_id?: string }) => String(r?.signal_id || "").trim())
      .filter(Boolean),
  );
  const priorDismissed = extractDismissedBriefState(existingBriefRes.data?.sources_json);
  const dismissedAlertSet = new Set(priorDismissed.dismissedAlertIds);
  const dismissedTimelineSet = new Set(priorDismissed.dismissedTimelineIds);
  const dismissedDedupeSet = new Set(priorDismissed.dismissedDedupeKeys);

  const signals = (Array.isArray(signalsRes.data) ? signalsRes.data : []) as L5SignalRow[];
  const inputs = Array.isArray(inputsRes.data) ? inputsRes.data : [];
  const tasks = Array.isArray(tasksRes.data) ? tasksRes.data : [];
  const zhixueRows = Array.isArray(zhixueRes.data) ? (zhixueRes.data as Array<Record<string, unknown>>) : [];
  const activeTemplates = (Array.isArray(templatesRes.data) ? templatesRes.data : []) as WorkspaceSkillRow[];
  const recentUserHints = (Array.isArray(recentMsgsRes.data) ? recentMsgsRes.data : [])
    .map((m: { content?: string }) => String(m.content || "").trim().slice(0, 120))
    .filter((t) => t.length >= 6)
    .slice(0, 4);

  const zhixue = summarizeZhixueContext(zhixueRows);

  // -------------------------------------------------------------------------
  // A. Build Crisp Zero-Fluff Today Timeline (Classes + Hard Deadlines Only)
  // -------------------------------------------------------------------------
  const timeline: L5TimelineItem[] = [];
  const todayTimetableSlots: Array<{ period: number; subject: string; className: string; notes: string }> = [];
  const tomorrowTimetableSlots: Array<{ period: number; subject: string; className: string; notes: string }> = [];
  const tomorrowWd = bj.weekday === 7 ? 1 : bj.weekday + 1;

  // M130: Honor this-week temporary schedule overrides (swap/substitute/cancel/exam)
  // before building today/tomorrow class timeline & prep alerts.
  if (settings.sources_enabled.timetable) {
    const baseTimetableSlots = extractTimetableSlotsFromEducationRows(inputs);
    const appliedSchedule = applyTempScheduleOverrides(
      baseTimetableSlots,
      tempOverridesState.overrides,
      nowMs,
    );
    for (const slot of appliedSchedule.teaching_slots) {
      const wd = Number(slot.day_of_week || 0);
      const period = Number(slot.period || 1);
      const subject = String(slot.subject || "课程").trim();
      const className = String(slot.class_name || "").trim();
      const notes = String(slot.notes || "").trim();
      if (wd === bj.weekday) {
        todayTimetableSlots.push({ period, subject, className, notes });
        const clock = PERIOD_CLOCKS[period] || `第${period}节`;
        timeline.push({
          id: `tt-${wd}-${period}-${className}`,
          time_label: clock,
          title: `${className ? `${className} ` : ""}${subject}`,
          tag: slot.override_badge ? `第${period}节·${slot.override_badge}` : `第${period}节`,
          kind: "class",
          source_kind: "timetable",
          urgent: period <= 4,
        });
      } else if (wd === tomorrowWd) {
        tomorrowTimetableSlots.push({ period, subject, className, notes });
      }
    }
  }

  for (const row of inputs) {
    const p = (row.payload || {}) as Record<string, unknown>;
    if (row.input_kind === "calendar") {
      const dt = String(p.date || "").slice(0, 10);
      const name = stripFluff(String(p.name || ""), 48);
      if (dt === todayIso && name && !/^第\d+周/u.test(name)) {
        timeline.push({
          id: `cal-${row.input_id}`,
          time_label: "全天",
          title: name,
          tag: "校历节点",
          kind: "meeting",
          source_kind: "timetable",
          urgent: true,
        });
      }
    }
  }

  for (const sig of signals) {
    if (isHandledSignalStatus(sig.status) || handledSignalIds.has(sig.signal_id)) continue;
    if (dismissedDedupeSet.has(`sig:${sig.signal_id}`)) continue;
    if (dismissedTimelineSet.has(`sig-tl-${sig.signal_id}`)) continue;
    if (sig.source_kind === "dingtalk" && !settings.sources_enabled.dingtalk) continue;
    if (sig.source_kind === "desktop_folder" && !settings.sources_enabled.desktop_folder) continue;
    const dl = diffDaysIso(sig.due_date, todayIso);
    if (dl === 0 || dl === -1) {
      timeline.push({
        id: `sig-tl-${sig.signal_id}`,
        time_label: sig.due_time || (dl === -1 ? "已逾期" : "今日截稿"),
        title: sig.title.slice(0, 36),
        tag: dl === -1 ? "逾期必交" : `${SOURCE_BADGES[sig.source_kind]}截稿`,
        kind: "deadline",
        source_kind: sig.source_kind,
        urgent: true,
      });
    }
  }

  for (const t of tasks) {
    if (dismissedTimelineSet.has(`task-tl-${t.task_id}`)) continue;
    const dl = diffDaysIso(t.due_date ? String(t.due_date).slice(0, 10) : null, todayIso);
    if (dl === 0) {
      timeline.push({
        id: `task-tl-${t.task_id}`,
        time_label: "今日截止",
        title: String(t.title || "").slice(0, 36),
        tag: "任务截稿",
        kind: "deadline",
        source_kind: "manual_clip",
        urgent: true,
      });
    }
  }

  timeline.sort((a, b) => a.time_label.localeCompare(b.time_label));

  // -------------------------------------------------------------------------
  // B. Build Prioritized Real-File Production Candidates (All 4 Sources)
  // -------------------------------------------------------------------------
  const candidates: ProductionCandidate[] = [];
  const seenKeys = new Set<string>();

  const pushCandidate = (c: ProductionCandidate) => {
    if (seenKeys.has(c.dedupe_key)) return;
    seenKeys.add(c.dedupe_key);
    candidates.push(c);
  };

  // Source 1 & 4: DingTalk + Desktop Folder + Manual Clip actionable deadlines/files (Highest Priority!)
  for (const sig of signals) {
    if (sig.source_kind === "dingtalk" && !settings.sources_enabled.dingtalk) continue;
    if (sig.source_kind === "desktop_folder" && !settings.sources_enabled.desktop_folder) continue;
    if (isHandledSignalStatus(sig.status) || handledSignalIds.has(sig.signal_id)) continue;
    if (dismissedDedupeSet.has(`sig:${sig.signal_id}`)) continue;

    const dl = diffDaysIso(sig.due_date, todayIso);
    if (dl !== null && dl > 3) continue; // Only focus on near-term actionable deliverables (<= 3 days)

    const urgencyTag =
      dl === -1
        ? "已逾期 · 立即交"
        : dl === 0
          ? `今日${sig.due_time ? ` ${sig.due_time}` : ""} 截稿`
          : dl === 1
            ? `明日${sig.due_time ? ` ${sig.due_time}` : ""} 截稿`
            : `${SOURCE_BADGES[sig.source_kind]}待处理`;

    const tplCat: ProductionCandidate["template_category"] =
      sig.action_kind === "class_prep"
        ? "study_guide"
        : sig.action_kind === "exam_review"
          ? "homework"
          : sig.deliverable_format === "word_docx"
            ? "research"
            : "homework";

    const rawCtxStr = sig.raw_context_json && Object.keys(sig.raw_context_json).length > 0
      ? JSON.stringify(sig.raw_context_json).slice(0, 1400)
      : "";

    pushCandidate({
      dedupe_key: `sig:${sig.signal_id}`,
      signal_id: sig.signal_id,
      source_kind: sig.source_kind,
      urgency_tag: urgencyTag,
      priority: sig.priority + (dl === 0 ? 10 : 0),
      title: sig.title,
      why_now: stripFluff(
        sig.summary
          ? `${SOURCE_BADGES[sig.source_kind]}：${sig.summary}`
          : `${SOURCE_BADGES[sig.source_kind]}识别到待交文件，已提前备好初稿`,
        48,
      ),
      action_kind: sig.action_kind,
      deliverable_format: sig.deliverable_format,
      template_category: tplCat,
      request_prompt: [
        `这是来自【${SOURCE_BADGES[sig.source_kind]}】的老师待交/待用文件任务，请直接产出达到 85% 完成度、老师下载微调 2 分钟即可提交的成品：`,
        `【文件标题】${sig.title}`,
        sig.summary ? `【具体要求】${sig.summary}` : "",
        sig.due_date ? `【截止时间】${sig.due_date}${sig.due_time ? ` ${sig.due_time}` : ""}` : "",
        zhixue.summaryText ? `【本班智学网真实学情数据（可直接引用）】${zhixue.summaryText}` : "",
        recentUserHints.length > 0 ? `【近期教学进度线索】${recentUserHints.slice(0, 2).join("；")}` : "",
      ].filter(Boolean).join("\n"),
      reference_material: rawCtxStr,
      subject: "数学",
      class_name: zhixue.latestClassName || "703",
      tweak_hint: `微调《${sig.title}》：请保留原版式，按我的补充修改：`,
    });
  }

  // Source 2 & 3: Timetable & Zhixuewang (STRICT NO-AI-FABRICATED-QUESTIONS POLICY)
  // Never auto-invent math exercises unattended! Surface crisp real-question-bank lookup alerts instead.
  const questionBankAlerts: L5HighValueAlert[] = [];
  if (settings.sources_enabled.zhixue && zhixue.weakPoints.length > 0) {
    const clsLabel = formatClassLabel(zhixue.latestClassName, "703班");
    const topWeak = zhixue.weakPoints.slice(0, 3).map((w) => w.replace(/（.*?）/gu, "")).join("、");
    questionBankAlerts.push({
      id: `l5alert-zx-${stableKeyHash(`${todayIso}:${clsLabel}`)}`,
      source_kind: "zhixue",
      source_badge: "智学网",
      urgency_tag: "近期易错点",
      title: `${clsLabel}：${topWeak}`.slice(0, 44),
      fact: zhixue.summaryText.slice(0, 56) || `近期易错点：${topWeak}`,
      action_label: "找真题",
      action_prompt: [
        `请针对 ${clsLabel} 近期易错点（${topWeak}），优先从公开真题与资料库整理真实配套练习：`,
        "1. 通过全网公开题库（open_question_search）检索带答案的真实题目；",
        "2. 查看我的资料库（read_materials）里有没有现成原卷或变式素材；",
        "3. 如我已连接第三方题库，再按需补充检索。",
        "整理好后可直接按所选题目直出可打印试卷。",
      ].join("\n"),
    });
  }

  if (settings.sources_enabled.timetable) {
    const activeSlots = (bj.hour >= 17 && tomorrowTimetableSlots.length > 0 ? tomorrowTimetableSlots : todayTimetableSlots)
      .filter((s) => !/^(?:自习|延时|班会|体育|午休)/u.test(s.subject))
      .sort((a, b) => a.period - b.period);
    const targetDayLabel = bj.hour >= 17 && tomorrowTimetableSlots.length > 0 ? "明日" : "今日";
    if (activeSlots.length > 0) {
      const slot = activeSlots[0];
      const clock = PERIOD_CLOCKS[slot.period] || `第${slot.period}节`;
      const clsLabel = formatClassLabel(slot.className || zhixue.latestClassName, "703班");
      const topWeak = zhixue.weakPoints.slice(0, 2).map((w) => w.replace(/（.*?）/gu, "")).join("、");
      questionBankAlerts.push({
        id: `l5alert-tt-${stableKeyHash(`${todayIso}:${clsLabel}:${slot.period}`)}`,
        source_kind: "timetable",
        source_badge: "课表",
        urgency_tag: `${targetDayLabel} ${clock}`,
        title: `${clsLabel} 第${slot.period}节 ${slot.subject}`,
        fact: topWeak ? `近期易错：${topWeak}` : `${targetDayLabel}第${slot.period}节${slot.subject}`,
        action_label: "找真题",
        action_prompt: [
          `帮我为${targetDayLabel}第 ${slot.period} 节 ${clsLabel} ${slot.subject}课查找真实配套真题：`,
          topWeak ? `重点围绕近期易错点：${topWeak}。` : "",
          "优先从全网公开题库（open_question_search）和我已上传的资料库（read_materials）检索带答案的真实原题，如已授权外部题库再按需补充。",
        ].filter(Boolean).join("\n"),
      });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);

  // -------------------------------------------------------------------------
  // C. Reconcile Existing Ready Deliverables + Produce Missing Top-N Real Files
  // -------------------------------------------------------------------------
  const rawExistingDeliverables: L5ReadyDeliverable[] = Array.isArray(existingBriefRes.data?.deliverables_json)
    ? (existingBriefRes.data.deliverables_json as L5ReadyDeliverable[])
    : [];
  const existingDeliverables = mergePreservedDeliverablesForBuild({
    existingDeliverables: rawExistingDeliverables,
    forceRebuild: params.forceRebuild === true,
    handledSignalIds,
  });
  for (const d of existingDeliverables) {
    if (isHandledDeliverableStatus(d.status)) {
      if (d.dedupe_key) dismissedDedupeSet.add(d.dedupe_key);
      if (d.signal_id) handledSignalIds.add(d.signal_id);
    }
  }
  const existingByKey = new Map<string, L5ReadyDeliverable>(
    existingDeliverables.map((d) => [d.dedupe_key, d]),
  );

  const finalDeliverables: L5ReadyDeliverable[] = [...existingDeliverables];
  const maxFiles = Math.min(
    6,
    Math.max(1, params.maxFilesOverride ?? settings.daily_max_files),
  );
  let producedNow = 0;

  const canAutoProduce = (cand: ProductionCandidate): boolean => {
    if (cand.action_kind === "submit_file" || cand.deliverable_format === "xlsx") return true;
    if (/(?:编题|出变式|AI\s*出|帮我编)/u.test(cand.request_prompt)) return true;
    // Only auto-typeset worksheets/exams when real source question text exists (never invent from bare filename!)
    return cand.reference_material.length >= 260 && !cand.reference_material.startsWith("{\"folder\":");
  };

  if (params.produceFiles !== false && cloudCfg?.apiKey) {
    const slotsLeft = Math.max(0, maxFiles - finalDeliverables.length);
    const toProduce = candidates
      .filter((cand) => !existingByKey.has(cand.dedupe_key) && canAutoProduce(cand))
      .slice(0, slotsLeft);

    const produceOne = async (cand: (typeof toProduce)[number]): Promise<L5ReadyDeliverable | null> => {
      try {
        if (cand.signal_id) {
          await adminDb
            .from("l5_signal_inbox")
            .update({ status: "producing", updated_at: new Date().toISOString() })
            .eq("workspace_id", workspaceId)
            .eq("signal_id", cand.signal_id);
        }

        const matchedTpl = resolveMatchingDocumentTemplate({
          templates: activeTemplates,
          explicitCategory: cand.template_category,
          title: cand.title,
          content: cand.request_prompt,
        });
        const normSpec = normalizeDocumentTemplateSpec(matchedTpl?.template_spec_json);

        let studioRes: Record<string, unknown> = {};
        let engineUsed: L5ReadyDeliverable["engine"] = "xelatex";
        let fileKind: L5ReadyDeliverable["file_kind"] = "pdf";
        let wfSummary = "";

        if (cand.deliverable_format === "xlsx") {
          engineUsed = "xlsx";
          fileKind = "excel";
          studioRes = await callDocStudio(
            "/generate/xlsx",
            {
              workspace_id: workspaceId,
              title: cand.title,
              subject: cand.subject,
              class_name: cand.class_name || undefined,
              sheets: [
                {
                  name: "核心数据汇总",
                  title: cand.title,
                  headers: ["项目/维度", "当前数据", "核查要点", "待教师微调项"],
                  rows: [
                    ["班级", cand.class_name || "703班", "来自固定周课表与智学网", "确认统计范围"],
                    ["近期均分率", zhixue.avgRate !== null ? `${Math.round(zhixue.avgRate <= 1 ? zhixue.avgRate * 100 : zhixue.avgRate)}%` : "待补录", zhixue.summaryText.slice(0, 60) || "无", "核对最新分数"],
                    ["高频薄弱点", zhixue.weakPoints.slice(0, 3).join("、") || "待补充", "优先讲评", "补充教学措施"],
                  ],
                  include_summary_row: false,
                },
              ],
            },
            35_000,
          );
          wfSummary = "Excel 表格 · 已填入最新班级数据";
        } else if (cand.deliverable_format === "word_docx" && cand.action_kind === "submit_file") {
          engineUsed = "docx_omml";
          fileKind = "word";
          const proseMd = await draftStructuredProseMarkdown({
            cloudCfg,
            title: cand.title,
            requestPrompt: cand.request_prompt,
            referenceMaterial: cand.reference_material,
            templateContent: matchedTpl?.content || "",
          });
          studioRes = await callDocStudio(
            "/generate/docx",
            {
              workspace_id: workspaceId,
              title: cand.title,
              meta_line: [cand.class_name || "", cand.subject || "数学", todayIso].filter(Boolean).join(" · "),
              content_markdown: proseMd,
              template_spec: { ...normSpec, output_format: "word_docx" },
              no_essay_underlines: true,
              add_solve_prefix: false,
              subject: cand.subject,
              class_name: cand.class_name || undefined,
              material_kind: "lesson_note",
            },
            45_000,
          );
          wfSummary = "Word · 黑白 · 公式可编辑";
        } else {
          const outFmt: "latex_pdf" | "word_docx" =
            cand.deliverable_format === "word_docx" ? "word_docx" : "latex_pdf";
          engineUsed = outFmt === "word_docx" ? "docx_omml" : "xelatex";
          fileKind = outFmt === "word_docx" ? "word" : "pdf";
          studioRes = await callDocStudioStream(
            "/workflow/teaching-doc",
            {
              workspace_id: workspaceId,
              title: cand.title,
              request_prompt: cand.request_prompt,
              reference_material: cand.reference_material,
              output_format: outFmt,
              template_category: cand.template_category,
              template_name: matchedTpl?.name || "",
              template_content: matchedTpl?.content || "",
              template_spec: { ...normSpec, output_format: outFmt },
              no_essay_underlines: true,
              add_solve_prefix: false,
              subject: cand.subject,
              class_name: cand.class_name || undefined,
              llm_cfg: {
                base_url: cloudCfg.baseUrl,
                api_key: cloudCfg.apiKey,
                model_id: cloudCfg.fallbackModelId || cloudCfg.modelId,
              },
              ...(params.visionCfg?.apiKey
                ? {
                    vision_cfg: {
                      base_url: params.visionCfg.baseUrl,
                      api_key: params.visionCfg.apiKey,
                      model_id: params.visionCfg.modelId,
                    },
                  }
                : {}),
            },
            undefined,
            150_000,
          );
          const wfObj = (studioRes.workflow && typeof studioRes.workflow === "object"
            ? studioRes.workflow
            : null) as { stages?: Array<{ id?: string; summary?: string }> } | null;
          const verSt = wfObj?.stages?.find((s) => s.id === "verifier");
          const criSt = wfObj?.stages?.find((s) => s.id === "critic");
          const bits: string[] = [];
          if (outFmt === "latex_pdf") {
            bits.push("印刷版 PDF");
          } else {
            const cnt = Number(studioRes.omml_count || 0);
            bits.push(cnt > 0 ? `Word 可编辑公式 ${cnt} 处` : "可编辑 Word");
          }
          if (verSt?.summary) {
            const m = verSt.summary.match(/\d+\/\d+/u);
            if (m) bits.push(`答案已核对 ${m[0]}`);
          }
          if (criSt?.summary) {
            bits.push("版面已检查");
          }
          wfSummary = bits.join(" · ");
        }

        if (studioRes.ok && typeof studioRes.storage_path === "string" && studioRes.storage_path) {
          const item: L5ReadyDeliverable = {
            item_id: `l5item-${stableKeyHash(`${todayIso}|${cand.dedupe_key}`)}`,
            dedupe_key: cand.dedupe_key,
            signal_id: cand.signal_id,
            source_kind: cand.source_kind,
            source_badge: SOURCE_BADGES[cand.source_kind],
            urgency_tag: cand.urgency_tag,
            title: String(studioRes.title || cand.title),
            why_now: cand.why_now,
            action_kind: cand.action_kind,
            deliverable_format: cand.deliverable_format,
            artifact_id: typeof studioRes.artifact_id === "string" ? studioRes.artifact_id : null,
            material_id: typeof studioRes.material_id === "string" ? studioRes.material_id : null,
            storage_path: String(studioRes.storage_path),
            file_name: String(studioRes.file_name || `${cand.title}.${fileKind === "pdf" ? "pdf" : fileKind === "excel" ? "xlsx" : "docx"}`),
            file_kind: fileKind,
            size_bytes: Number(studioRes.size_bytes || 0),
            page_count: typeof studioRes.page_count === "number" ? studioRes.page_count : null,
            engine: engineUsed,
            workflow_summary: wfSummary || (fileKind === "pdf" ? "印刷版 PDF" : "可编辑 Word"),
            status: "ready",
            tweak_hint: cand.tweak_hint,
            updated_at: new Date().toISOString(),
          };
          if (cand.signal_id) {
            await adminDb
              .from("l5_signal_inbox")
              .update({ status: "ready", updated_at: new Date().toISOString() })
              .eq("workspace_id", workspaceId)
              .eq("signal_id", cand.signal_id);
          }
          return item;
        }
        if (cand.signal_id) {
          await adminDb
            .from("l5_signal_inbox")
            .update({ status: "pending", updated_at: new Date().toISOString() })
            .eq("workspace_id", workspaceId)
            .eq("signal_id", cand.signal_id);
        }
        return null;
      } catch (prodErr) {
        console.warn("[L5 Morning Desk] pre-production candidate skipped:", cand.title, prodErr);
        if (cand.signal_id) {
          await adminDb
            .from("l5_signal_inbox")
            .update({ status: "pending", updated_at: new Date().toISOString() })
            .eq("workspace_id", workspaceId)
            .eq("signal_id", cand.signal_id);
        }
        return null;
      }
    };

    const batchResults = await Promise.all(toProduce.map((cand) => produceOne(cand)));
    for (const item of batchResults) {
      if (!item) continue;
      finalDeliverables.push(item);
      existingByKey.set(item.dedupe_key, item);
      producedNow += 1;
    }
  }

  // -------------------------------------------------------------------------
  // D. High-Value Alerts ONLY (Max 3 — Zero Fluff, Never Duplicate Ready/Handled Items!)
  // -------------------------------------------------------------------------
  const alerts: L5HighValueAlert[] = [];
  for (const cand of candidates) {
    if (alerts.length >= 3) break;
    if (existingByKey.has(cand.dedupe_key)) continue; // Already turned into a ready or handled file!
    if (dismissedDedupeSet.has(cand.dedupe_key)) continue;
    if (cand.signal_id && handledSignalIds.has(cand.signal_id)) continue;
    const alertId = `l5alert-${stableKeyHash(cand.dedupe_key)}`;
    if (dismissedAlertSet.has(alertId)) continue;
    if (cand.priority >= 80) {
      alerts.push({
        id: alertId,
        signal_id: cand.signal_id,
        dedupe_key: cand.dedupe_key,
        status: "open",
        source_kind: cand.source_kind,
        source_badge: SOURCE_BADGES[cand.source_kind],
        urgency_tag: cand.urgency_tag,
        title: cand.title.slice(0, 44),
        fact: cand.why_now,
        action_label: "生成",
        action_prompt: cand.request_prompt,
      });
    }
  }
  for (const qb of questionBankAlerts) {
    if (alerts.length >= 3) break;
    if (dismissedAlertSet.has(qb.id)) continue;
    alerts.push({ ...qb, status: "open" });
  }

  // -------------------------------------------------------------------------
  // E. Pure-Fact Minimal Headline & Persist Brief (Zero AI-Salesman Copy!)
  // -------------------------------------------------------------------------
  const activeReady = finalDeliverables.filter((d) => !isHandledDeliverableStatus(d.status));
  const filteredTimeline = timeline.filter((slot) => {
    if (dismissedTimelineSet.has(slot.id)) return false;
    const sid = extractTimelineSignalId(slot.id);
    if (sid && handledSignalIds.has(sid)) return false;
    return true;
  });
  const urgentCount = filteredTimeline.filter((t) => t.kind === "deadline").length;
  const classCount = todayTimetableSlots.length;
  const headlineParts: string[] = [];
  if (classCount > 0) headlineParts.push(`${classCount} 节课`);
  if (urgentCount > 0) headlineParts.push(`${urgentCount} 项待交`);
  if (activeReady.length > 0) headlineParts.push(`${activeReady.length} 份文件`);
  const headline = headlineParts.length > 0 ? headlineParts.join(" · ") : "今日无待交";

  const activeSignalsOnly = signals.filter(
    (s) => !isHandledSignalStatus(s.status) && !handledSignalIds.has(s.signal_id),
  );
  const sourcesSummary = {
    dingtalk_signals: activeSignalsOnly.filter((s) => s.source_kind === "dingtalk").length,
    timetable_today_slots: classCount,
    zhixue_synced_at: zhixue.syncedAt,
    zhixue_weak_count: zhixue.weakPoints.length,
    desktop_folder_signals: activeSignalsOnly.filter((s) => s.source_kind === "desktop_folder").length,
    last_dingtalk_sync_at: settings.last_dingtalk_sync_at,
    last_desktop_sync_at: settings.last_desktop_sync_at,
    dismissed_alert_ids: Array.from(dismissedAlertSet).slice(0, 240),
    dismissed_timeline_ids: Array.from(dismissedTimelineSet).slice(0, 240),
    dismissed_dedupe_keys: Array.from(dismissedDedupeSet).slice(0, 240),
  };

  const briefId = `l5brief-${workspaceId.slice(0, 8)}-${todayIso}`;
  let pushedAt: string | null =
    typeof existingBriefRes.data?.pushed_at === "string" ? existingBriefRes.data.pushed_at : null;
  let pushedDevices = 0;

  const morningGov = evaluateCentralPushGovernor({
    channel: "l5_morning_desk",
    nowMs: Date.now(),
    quietHoursEnabled: true,
    allowWeekend: false,
  });
  if (
    params.sendPush &&
    params.sendPushFn &&
    morningGov.allow &&
    !pushedAt &&
    (activeReady.length > 0 || urgentCount > 0)
  ) {
    const pushTitle = activeReady.length > 0
      ? `${activeReady.length} 份今日文件`
      : `${urgentCount} 项今日待交`;
    const bodyLines = activeReady.length > 0
      ? activeReady.slice(0, 2).map((d, i) => `${i === 0 ? "①" : "②"} ${d.urgency_tag}《${d.file_name}》`).join(" ")
      : timeline.filter((t) => t.kind === "deadline").slice(0, 2).map((t) => `${t.time_label} ${t.title}`).join("；");
    pushedDevices = await params.sendPushFn(pushTitle, bodyLines.slice(0, 140), {
      source: "edupi_l5_morning_desk",
      route: "/(tabs)",
      brief_date: todayIso,
    });
    if (pushedDevices > 0) {
      pushedAt = new Date().toISOString();
    }
  }

  const nowIso = new Date().toISOString();
  await adminDb.from("l5_morning_briefs").upsert(
    {
      brief_id: briefId,
      workspace_id: workspaceId,
      brief_date: todayIso,
      headline,
      timeline_json: filteredTimeline,
      deliverables_json: finalDeliverables,
      alerts_json: alerts,
      sources_json: sourcesSummary,
      pushed_at: pushedAt,
      generated_at: existingBriefRes.data?.generated_at || nowIso,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,brief_date" },
  );

  const hydratedDeliverables = await Promise.all(
    activeReady.map(async (item) => ({
      ...item,
      download_url: await signStoragePathBestEffort(item.storage_path, signUrlFn, workspaceId),
    })),
  );

  return {
    brief: {
      brief_id: briefId,
      workspace_id: workspaceId,
      brief_date: todayIso,
      headline,
      timeline: filteredTimeline,
      deliverables: hydratedDeliverables,
      alerts,
      sources: {
        dingtalk_signals: sourcesSummary.dingtalk_signals,
        timetable_today_slots: sourcesSummary.timetable_today_slots,
        zhixue_synced_at: sourcesSummary.zhixue_synced_at,
        zhixue_weak_count: sourcesSummary.zhixue_weak_count,
        desktop_folder_signals: sourcesSummary.desktop_folder_signals,
        last_dingtalk_sync_at: sourcesSummary.last_dingtalk_sync_at,
        last_desktop_sync_at: sourcesSummary.last_desktop_sync_at,
      },
      pushed_at: pushedAt,
      generated_at: String(existingBriefRes.data?.generated_at || nowIso),
      updated_at: nowIso,
    },
    produced_now: producedNow,
    pushed_devices: pushedDevices,
  };
}

// ============================================================================
// 6. Deliverable Status Action (Download / Tweak / Submitted / Skipped)
// ============================================================================

export async function applyL5DeliverableAction(params: {
  adminDb: AdminDb;
  workspaceId: string;
  itemId: string;
  action: L5DeliverableStatus;
  briefDate?: string;
  signUrlFn?: SignUrlFn;
}): Promise<{
  ok: boolean;
  item: L5ReadyDeliverable | null;
  tweak_chat_prompt?: string;
}> {
  const { adminDb, workspaceId, itemId, action, signUrlFn } = params;
  const bj = getBeijingNowParts();
  const targetDate = params.briefDate || bj.isoDate;

  const { data: row } = await adminDb
    .from("l5_morning_briefs")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("brief_date", targetDate)
    .maybeSingle();

  if (!row || !Array.isArray(row.deliverables_json)) {
    return { ok: false, item: null };
  }

  let updatedItem: L5ReadyDeliverable | null = null;
  const nextList = (row.deliverables_json as L5ReadyDeliverable[]).map((item) => {
    if (item.item_id !== itemId) return item;
    updatedItem = { ...item, status: action, updated_at: bj.nowIso };
    return updatedItem;
  });

  if (!updatedItem) {
    return { ok: false, item: null };
  }

  const foundItem = updatedItem as L5ReadyDeliverable;
  const isNowHandled = isHandledDeliverableStatus(action);
  if (foundItem.signal_id && isNowHandled) {
    await adminDb
      .from("l5_signal_inbox")
      .update({
        status: action === "submitted" ? "done" : "dismissed",
        updated_at: bj.nowIso,
      })
      .eq("workspace_id", workspaceId)
      .eq("signal_id", foundItem.signal_id);
  }

  const rawSources = (row.sources_json && typeof row.sources_json === "object" && !Array.isArray(row.sources_json)
    ? { ...(row.sources_json as Record<string, unknown>) }
    : {}) as Record<string, unknown>;
  const prevDismissed = extractDismissedBriefState(rawSources);
  const nextDismissedDedupe = isNowHandled
    ? appendUniqueStrings(prevDismissed.dismissedDedupeKeys, [foundItem.dedupe_key])
    : prevDismissed.dismissedDedupeKeys;
  const nextDismissedAlerts = isNowHandled && foundItem.signal_id
    ? appendUniqueStrings(prevDismissed.dismissedAlertIds, [`l5alert-${stableBriefHash(`sig:${foundItem.signal_id}`)}`])
    : prevDismissed.dismissedAlertIds;
  const nextDismissedTimeline = isNowHandled && foundItem.signal_id
    ? appendUniqueStrings(prevDismissed.dismissedTimelineIds, [`sig-tl-${foundItem.signal_id}`])
    : prevDismissed.dismissedTimelineIds;

  rawSources.dismissed_dedupe_keys = nextDismissedDedupe;
  rawSources.dismissed_alert_ids = nextDismissedAlerts;
  rawSources.dismissed_timeline_ids = nextDismissedTimeline;

  const { data: openSigs } = await adminDb
    .from("l5_signal_inbox")
    .select("signal_id,source_kind,status")
    .eq("workspace_id", workspaceId)
    .in("status", ["pending", "producing", "ready"])
    .limit(60);

  const reconciled = reconcileL5BriefView({
    rawDeliverables: nextList,
    rawAlerts: Array.isArray(row.alerts_json) ? (row.alerts_json as L5HighValueAlert[]) : [],
    rawTimeline: Array.isArray(row.timeline_json) ? (row.timeline_json as L5TimelineItem[]) : [],
    rawSources,
    handledSignalIds: foundItem.signal_id && isNowHandled ? new Set([foundItem.signal_id]) : undefined,
    activeSignals: Array.isArray(openSigs) ? openSigs : undefined,
  });

  rawSources.dingtalk_signals = reconciled.dingtalkSignalsCount;
  rawSources.desktop_folder_signals = reconciled.desktopFolderSignalsCount;

  await adminDb
    .from("l5_morning_briefs")
    .update({
      headline: reconciled.headline,
      deliverables_json: nextList,
      alerts_json: reconciled.visibleAlerts,
      timeline_json: reconciled.visibleTimeline,
      sources_json: rawSources,
      updated_at: bj.nowIso,
    })
    .eq("workspace_id", workspaceId)
    .eq("brief_date", targetDate);

  const tweakPrompt = [
    `帮我改一下今天备好的《${foundItem.file_name}》：`,
    `[原文件存储路径: ${foundItem.storage_path}]`,
    foundItem.material_id ? `[材料ID: ${foundItem.material_id}]` : "",
    foundItem.file_kind === "word"
      ? "（请在原 Word 文档里直接修改，保留原来的公式和排版）"
      : "（请按我的意见修改后重新生成新版 PDF，如果我需要 Word 版也可以直接转）",
  ].filter(Boolean).join("\n");

  return {
    ok: true,
    item: {
      ...foundItem,
      download_url: await signStoragePathBestEffort(foundItem.storage_path, signUrlFn, workspaceId),
    },
    tweak_chat_prompt: tweakPrompt,
  };
}

// ============================================================================
// 7. M81: Dismiss / Complete File & Message Alerts, Timeline Deadlines & Signals
// ============================================================================

export async function applyL5AlertAction(params: {
  adminDb: AdminDb;
  workspaceId: string;
  targetKind: "alert" | "timeline";
  targetId: string;
  signalId?: string | null;
  statusAction: "done" | "dismissed";
  briefDate?: string;
}): Promise<{
  ok: boolean;
  resolved_signal_id: string | null;
  headline: string | null;
}> {
  const { adminDb, workspaceId, targetKind, targetId, statusAction } = params;
  const bj = getBeijingNowParts();
  const targetDate = params.briefDate || bj.isoDate;

  const [briefRes, openSigsRes] = await Promise.all([
    adminDb
      .from("l5_morning_briefs")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("brief_date", targetDate)
      .maybeSingle(),
    adminDb
      .from("l5_signal_inbox")
      .select("signal_id,source_kind,status")
      .eq("workspace_id", workspaceId)
      .in("status", ["pending", "producing", "ready"])
      .limit(120),
  ]);

  const row = briefRes.data as Record<string, unknown> | null;
  const openSigs = Array.isArray(openSigsRes.data)
    ? (openSigsRes.data as Array<{ signal_id: string; source_kind: string; status: string }>)
    : [];

  let resolvedSignalId = String(params.signalId || "").trim() || null;
  let matchedDedupeKey: string | null = null;

  if (!resolvedSignalId && targetKind === "timeline") {
    resolvedSignalId = extractTimelineSignalId(targetId);
  }
  if (row && targetKind === "alert" && Array.isArray(row.alerts_json)) {
    const hit = (row.alerts_json as L5HighValueAlert[]).find((a) => a.id === targetId);
    if (hit) {
      if (!resolvedSignalId && hit.signal_id) resolvedSignalId = String(hit.signal_id).trim();
      if (hit.dedupe_key) matchedDedupeKey = String(hit.dedupe_key).trim();
    }
  }
  if (!resolvedSignalId && targetKind === "alert") {
    resolvedSignalId = resolveLegacyAlertSignalId(targetId, openSigs);
  }
  if (resolvedSignalId && !matchedDedupeKey) {
    matchedDedupeKey = `sig:${resolvedSignalId}`;
  }

  if (resolvedSignalId) {
    await adminDb
      .from("l5_signal_inbox")
      .update({ status: statusAction, updated_at: bj.nowIso })
      .eq("workspace_id", workspaceId)
      .eq("signal_id", resolvedSignalId);
  }

  if (!row) {
    return { ok: Boolean(resolvedSignalId), resolved_signal_id: resolvedSignalId, headline: null };
  }

  const rawSources = (row.sources_json && typeof row.sources_json === "object" && !Array.isArray(row.sources_json)
    ? { ...(row.sources_json as Record<string, unknown>) }
    : {}) as Record<string, unknown>;
  const prev = extractDismissedBriefState(rawSources);

  rawSources.dismissed_alert_ids = appendUniqueStrings(prev.dismissedAlertIds, [
    targetKind === "alert" ? targetId : null,
    resolvedSignalId ? `l5alert-${stableBriefHash(`sig:${resolvedSignalId}`)}` : null,
  ]);
  rawSources.dismissed_timeline_ids = appendUniqueStrings(prev.dismissedTimelineIds, [
    targetKind === "timeline" ? targetId : null,
    resolvedSignalId ? `sig-tl-${resolvedSignalId}` : null,
  ]);
  rawSources.dismissed_dedupe_keys = appendUniqueStrings(prev.dismissedDedupeKeys, [matchedDedupeKey]);

  const rawDeliverables = Array.isArray(row.deliverables_json)
    ? (row.deliverables_json as L5ReadyDeliverable[])
    : [];
  const nextDeliverables = resolvedSignalId
    ? rawDeliverables.map((d) =>
        d.signal_id === resolvedSignalId && !isHandledDeliverableStatus(d.status)
          ? { ...d, status: (statusAction === "done" ? "submitted" : "skipped") as L5DeliverableStatus, updated_at: bj.nowIso }
          : d,
      )
    : rawDeliverables;

  const remainingSignals = resolvedSignalId
    ? openSigs.filter((s) => s.signal_id !== resolvedSignalId)
    : openSigs;

  const reconciled = reconcileL5BriefView({
    rawDeliverables: nextDeliverables,
    rawAlerts: Array.isArray(row.alerts_json) ? (row.alerts_json as L5HighValueAlert[]) : [],
    rawTimeline: Array.isArray(row.timeline_json) ? (row.timeline_json as L5TimelineItem[]) : [],
    rawSources,
    handledSignalIds: resolvedSignalId ? new Set([resolvedSignalId]) : undefined,
    activeSignals: remainingSignals,
  });

  rawSources.dingtalk_signals = reconciled.dingtalkSignalsCount;
  rawSources.desktop_folder_signals = reconciled.desktopFolderSignalsCount;

  await adminDb
    .from("l5_morning_briefs")
    .update({
      headline: reconciled.headline,
      deliverables_json: nextDeliverables,
      alerts_json: reconciled.visibleAlerts,
      timeline_json: reconciled.visibleTimeline,
      sources_json: rawSources,
      updated_at: bj.nowIso,
    })
    .eq("workspace_id", workspaceId)
    .eq("brief_date", targetDate);

  return {
    ok: true,
    resolved_signal_id: resolvedSignalId,
    headline: reconciled.headline,
  };
}

export async function applyL5SignalAction(params: {
  adminDb: AdminDb;
  workspaceId: string;
  signalIds?: string[];
  clearAllPending?: boolean;
  sourceKind?: L5SourceKind | null;
  statusAction: "done" | "dismissed";
  briefDate?: string;
}): Promise<{
  ok: true;
  updated_count: number;
  headline: string | null;
}> {
  const { adminDb, workspaceId, statusAction } = params;
  const bj = getBeijingNowParts();
  const targetDate = params.briefDate || bj.isoDate;

  let query = adminDb
    .from("l5_signal_inbox")
    .update({ status: statusAction, updated_at: bj.nowIso })
    .eq("workspace_id", workspaceId)
    .in("status", ["pending", "producing", "ready"]);

  if (params.clearAllPending) {
    if (params.sourceKind) {
      query = query.eq("source_kind", params.sourceKind);
    }
  } else {
    const cleanIds = Array.from(
      new Set((params.signalIds || []).map((id) => String(id || "").trim()).filter(Boolean)),
    ).slice(0, 60);
    if (cleanIds.length === 0) {
      return { ok: true, updated_count: 0, headline: null };
    }
    query = query.in("signal_id", cleanIds);
  }

  const { data: updatedRows, error: updErr } = await query.select("signal_id");
  if (updErr) {
    throw new Error(`更新待处理提醒失败：${updErr.message}`);
  }
  const touchedIds = (Array.isArray(updatedRows) ? updatedRows : [])
    .map((r: { signal_id?: string }) => String(r?.signal_id || "").trim())
    .filter(Boolean);

  const [briefRes, openSigsRes] = await Promise.all([
    adminDb
      .from("l5_morning_briefs")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("brief_date", targetDate)
      .maybeSingle(),
    adminDb
      .from("l5_signal_inbox")
      .select("signal_id,source_kind,status")
      .eq("workspace_id", workspaceId)
      .in("status", ["pending", "producing", "ready"])
      .limit(120),
  ]);

  const row = briefRes.data as Record<string, unknown> | null;
  if (!row) {
    return { ok: true, updated_count: touchedIds.length, headline: null };
  }

  const touchedSet = new Set(touchedIds);
  const rawSources = (row.sources_json && typeof row.sources_json === "object" && !Array.isArray(row.sources_json)
    ? { ...(row.sources_json as Record<string, unknown>) }
    : {}) as Record<string, unknown>;
  const prev = extractDismissedBriefState(rawSources);

  rawSources.dismissed_alert_ids = appendUniqueStrings(
    prev.dismissedAlertIds,
    touchedIds.map((sid) => `l5alert-${stableBriefHash(`sig:${sid}`)}`),
  );
  rawSources.dismissed_timeline_ids = appendUniqueStrings(
    prev.dismissedTimelineIds,
    touchedIds.map((sid) => `sig-tl-${sid}`),
  );
  rawSources.dismissed_dedupe_keys = appendUniqueStrings(
    prev.dismissedDedupeKeys,
    touchedIds.map((sid) => `sig:${sid}`),
  );

  const rawDeliverables = Array.isArray(row.deliverables_json)
    ? (row.deliverables_json as L5ReadyDeliverable[])
    : [];
  const nextDeliverables = rawDeliverables.map((d) =>
    d.signal_id && touchedSet.has(d.signal_id) && !isHandledDeliverableStatus(d.status)
      ? { ...d, status: (statusAction === "done" ? "submitted" : "skipped") as L5DeliverableStatus, updated_at: bj.nowIso }
      : d,
  );

  const reconciled = reconcileL5BriefView({
    rawDeliverables: nextDeliverables,
    rawAlerts: Array.isArray(row.alerts_json) ? (row.alerts_json as L5HighValueAlert[]) : [],
    rawTimeline: Array.isArray(row.timeline_json) ? (row.timeline_json as L5TimelineItem[]) : [],
    rawSources,
    handledSignalIds: touchedSet,
    activeSignals: Array.isArray(openSigsRes.data) ? openSigsRes.data : [],
  });

  rawSources.dingtalk_signals = reconciled.dingtalkSignalsCount;
  rawSources.desktop_folder_signals = reconciled.desktopFolderSignalsCount;

  await adminDb
    .from("l5_morning_briefs")
    .update({
      headline: reconciled.headline,
      deliverables_json: nextDeliverables,
      alerts_json: reconciled.visibleAlerts,
      timeline_json: reconciled.visibleTimeline,
      sources_json: rawSources,
      updated_at: bj.nowIso,
    })
    .eq("workspace_id", workspaceId)
    .eq("brief_date", targetDate);

  return {
    ok: true,
    updated_count: touchedIds.length,
    headline: reconciled.headline,
  };
}

/**
 * M82-B: Idempotently convert an L5 alert or pending signal into a workspace task,
 * optionally marking the source alert/signal done and recomputing today's headline.
 */
export async function convertL5SignalToTask(params: {
  adminDb: AdminDb;
  workspaceId: string;
  signalId?: string | null;
  alertId?: string | null;
  title: string;
  dueDate?: string | null;
  note?: string | null;
  markDone?: boolean;
  briefDate?: string;
}): Promise<{
  ok: true;
  task_id: string;
  created: boolean;
  deduped: boolean;
  headline: string | null;
  external_send: false;
}> {
  const { adminDb, workspaceId } = params;
  const bj = getBeijingNowParts();
  const title = String(params.title || "").trim().slice(0, 120);
  if (!title) {
    throw new Error("请提供待办标题");
  }
  const cleanSignalId = String(params.signalId || "").trim() || null;
  const cleanAlertId = String(params.alertId || "").trim() || null;
  const rawDue = String(params.dueDate || "").trim();
  const dueDate = /^\d{4}-\d{2}-\d{2}$/u.test(rawDue) ? rawDue : bj.isoDate;
  const note = String(params.note || "").trim().slice(0, 400);

  let effectiveSignalId = cleanSignalId;
  if (!effectiveSignalId && cleanAlertId) {
    const { data: openSigs } = await adminDb
      .from("l5_signal_inbox")
      .select("signal_id")
      .eq("workspace_id", workspaceId)
      .in("status", ["pending", "producing", "ready"])
      .limit(120);
    if (Array.isArray(openSigs)) {
      effectiveSignalId = resolveLegacyAlertSignalId(
        cleanAlertId,
        openSigs as Array<{ signal_id: string }>,
      );
    }
  }

  const dedupeSeed = effectiveSignalId || cleanAlertId || title;
  const taskId = `tsk-l5-${stableBriefHash(`${workspaceId}:${dedupeSeed}`)}`;

  const { data: existingTask } = await adminDb
    .from("tasks")
    .select("task_id")
    .eq("workspace_id", workspaceId)
    .eq("task_id", taskId)
    .is("deleted_at", null)
    .maybeSingle();

  let created = false;
  let deduped = false;
  if (existingTask) {
    deduped = true;
  } else {
    const { error: insErr } = await adminDb.from("tasks").insert({
      workspace_id: workspaceId,
      task_id: taskId,
      title,
      due_date: dueDate,
      note,
      stage: "todo",
      status: "planned",
      revision: 1,
      task: {
        task_id: taskId,
        title,
        due_date: dueDate,
        note,
        stage: "todo",
        source: "l5_signal_kit",
        signal_id: effectiveSignalId,
        alert_id: cleanAlertId,
      },
      external_send: false,
    });
    if (insErr) {
      // Handle race condition on duplicate PK gracefully
      if (/duplicate key|23505/iu.test(String(insErr.message || ""))) {
        deduped = true;
      } else {
        throw new Error(`创建待办失败：${insErr.message}`);
      }
    } else {
      created = true;
    }
  }

  let headline: string | null = null;
  if (params.markDone === true) {
    if (cleanAlertId) {
      const res = await applyL5AlertAction({
        adminDb,
        workspaceId,
        targetKind: "alert",
        targetId: cleanAlertId,
        signalId: effectiveSignalId,
        statusAction: "done",
        briefDate: params.briefDate,
      });
      headline = res.headline;
    } else if (effectiveSignalId) {
      const res = await applyL5SignalAction({
        adminDb,
        workspaceId,
        signalIds: [effectiveSignalId],
        statusAction: "done",
        briefDate: params.briefDate,
      });
      headline = res.headline;
    }
  }

  return {
    ok: true,
    task_id: taskId,
    created,
    deduped,
    headline,
    external_send: false,
  };
}
