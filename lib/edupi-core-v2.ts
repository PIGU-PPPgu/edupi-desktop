import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadEduPiCompatManifest } from "./edupi-bridge-manifest";
import { buildEducationContractFromWorkspace, type EducationContract } from "./edupi-education-contract";

export type CoreV2ToolId =
  | "edu_context_load"
  | "edu_math_verify"
  | "edu_class_diagnose"
  | "edu_class_optimize"
  | "edu_verify_and_repair"
  | "edu_artifact_deliver"
  | "edu_web_research"
  | "edu_memory_and_rsi";

export interface CoreV2ToolMeta {
  id: CoreV2ToolId;
  label: string;
  summary: string;
}

export const CORE_V2_MICROKERNEL_TOOLS: readonly CoreV2ToolMeta[] = [
  { id: "edu_context_load", label: "按需载入教学规范", summary: "完整加载匹配的 47 项教学技能协议与班级上下文，减少提示词噪音" },
  { id: "edu_math_verify", label: "理科验算与课时核查", summary: "符号求解方程、核对等价性及试卷分值/课时总计" },
  { id: "edu_class_diagnose", label: "学情认知诊断", summary: "追踪知识点掌握度、定位前置薄弱链与班级增值分析" },
  { id: "edu_class_optimize", label: "排座与均衡分组", summary: "按身高、视力与避让约束求解 0 违约排座与均衡分组" },
  { id: "edu_verify_and_repair", label: "自动核验与校准", summary: "核查防串档、数据幻觉、评语雷同度与不当措辞并限轮返工" },
  { id: "edu_artifact_deliver", label: "文档渲染与提前备稿", summary: "生成并读回核验真实 Word/Excel 成品，仅本地待审绝不外发" },
  { id: "edu_web_research", label: "合规教研检索", summary: "多级联网搜寻官源课标与教研资料并保留溯源引用" },
  { id: "edu_memory_and_rsi", label: "记忆溯源与习惯演进", summary: "只读证据链回忆与知情同意下的本地习惯技能检索" },
] as const;

export type DesktopAnticipatoryScenarioId =
  | "term_student_reports"
  | "parent_meeting_pack"
  | "open_lesson_prep"
  | "exam_analysis_pack"
  | "next_day_lesson_pack";

export interface DesktopAnticipatoryScenarioSpec {
  id: DesktopAnticipatoryScenarioId;
  title: string;
  lead_days: number;
  estimated_tokens: number;
  output_format: "docx" | "pptx" | "markdown";
  summary: string;
  default_enabled: boolean;
  match_pattern: RegExp;
  checklist: readonly string[];
}

export const DESKTOP_ANTICIPATORY_SCENARIOS: readonly DesktopAnticipatoryScenarioSpec[] = [
  {
    id: "term_student_reports",
    title: "期末学生发展报告与评语",
    lead_days: 7,
    estimated_tokens: 3200,
    output_format: "docx",
    summary: "截止前 7 天自动汇总班级数据、核查零串档评语并产出待审 Word",
    default_enabled: true,
    match_pattern: /(期末|学期总结|学生发展报告|评语截止|综合素质评价|成绩单评语)/u,
    checklist: [
      "逐生核对姓名、班级与本学期事实观察，确保零串档",
      "检查评语雷同度与不当措辞，保留具体行为证据",
      "确认评语与发展建议经教师复核后再导出打印（绝不自动外发）",
    ],
  },
  {
    id: "parent_meeting_pack",
    title: "家长会发言稿与班情包",
    lead_days: 5,
    estimated_tokens: 2400,
    output_format: "docx",
    summary: "家长会前 5 天备好发言提纲与亮点数据，绝不自动外发",
    default_enabled: true,
    match_pattern: /(家长会|家校开放日|家长开放日)/u,
    checklist: [
      "核对班级整体学情趋势与近期重点进步点（避免公开个体隐私分数）",
      "整理家校协同建议清单与关键时间节点提醒",
      "会前由教师确认发言提纲与需个别面谈的重点事项",
    ],
  },
  {
    id: "open_lesson_prep",
    title: "公开课 / 教研课教案与课件",
    lead_days: 3,
    estimated_tokens: 2800,
    output_format: "docx",
    summary: "公开课前 3 天预备分层教案、板书结构与关键追问句",
    default_enabled: true,
    match_pattern: /(公开课|示范课|赛课|教研课|观摩课|汇报课)/u,
    checklist: [
      "核对教学重难点、课时节奏分配与核心板书框架",
      "复核课堂探究例题、变式题与标准解答步骤",
      "准备分层追问问题链与课堂生成应对预案",
    ],
  },
  {
    id: "exam_analysis_pack",
    title: "月考 / 期中质量分析包",
    lead_days: 2,
    estimated_tokens: 2200,
    output_format: "docx",
    summary: "考后汇报前 2 天完成薄弱点诊断与分层讲评清单",
    default_enabled: true,
    match_pattern: /(月考|期中|质量分析|段考|联考|考情分析)/u,
    checklist: [
      "核对各题得分率、失分集中知识点与前置薄弱环节",
      "按分层目标整理临界生辅导清单与讲评重点题序",
      "复核讲评课巩固变式练习及答案后投入课堂",
    ],
  },
  {
    id: "next_day_lesson_pack",
    title: "次日核心课学案与随堂小练",
    lead_days: 1,
    estimated_tokens: 1600,
    output_format: "docx",
    summary: "提前 1 天备好导学案与核对版小测，到点直接打印使用",
    default_enabled: true,
    match_pattern: /(新授课|复习课|讲评课|专题课|导学案|随堂小练)/u,
    checklist: [
      "核对本节学习目标、课前热身与例题梯度",
      "逐题复核随堂小练题干、条件完整性与标准答案",
      "确认分层作业量与预计完成时长后打印下发",
    ],
  },
] as const;

export interface DesktopAnticipatoryPrefs {
  enabled: boolean;
  daily_max_runs: number;
  daily_max_tokens: number;
  scenario_switches: Record<DesktopAnticipatoryScenarioId, boolean>;
}

export interface DesktopScienceSandboxStatus {
  checked_at: string;
  available: boolean;
  python_bin_label: string;
  packages: {
    sympy: string | null;
    ortools: boolean;
    scipy: string | null;
    docx: string | null;
    openpyxl: string | null;
  };
}

export interface DesktopAnticipatoryEvent {
  id: string;
  title: string;
  due_date: string;
  source?: "calendar" | "task";
  notes?: string;
  event_type?: string;
  task_id?: string;
  material_id?: string;
  deliverables?: string[];
  executable_by_core_prep?: boolean;
}

export interface DesktopAnticipatoryScheduledItem {
  event_key: string;
  event_id: string;
  scenario_id: DesktopAnticipatoryScenarioId;
  scenario_title: string;
  title: string;
  due_date: string;
  days_until: number;
  lead_days: number;
  estimated_tokens: number;
  output_format: "docx" | "pptx" | "markdown";
  source: "calendar" | "task";
  notes?: string;
  task_id?: string;
  deliverables?: string[];
  executable_by_core_prep?: boolean;
  status: "ready_to_prebuild";
  requires_teacher_review: true;
  external_send: false;
}

export interface DesktopAnticipatoryDeliveryReceipt {
  event_key: string;
  scenario_id: DesktopAnticipatoryScenarioId;
  scenario_title: string;
  title: string;
  due_date: string;
  execution_mode: "core_prepare_task" | "local_docx_artifact" | "local_markdown_artifact";
  artifact_id: string | null;
  relative_path: string | null;
  format: "docx" | "md" | "core_task";
  size_bytes: number;
  verified_readback: boolean;
  verified_paragraphs: number;
  task_id: string | null;
  generated_at: string;
  requires_teacher_review: true;
  external_send: false;
}

export interface DesktopAnticipatoryLedger {
  version: 1;
  daily_usage: Record<string, { runs: number; tokens: number }>;
  deliveries: DesktopAnticipatoryDeliveryReceipt[];
}

export interface DesktopWorkspaceContextSummary {
  calendar_count: number;
  task_count: number;
  student_count: number;
  material_count: number;
  class_names: string[];
  material_titles: string[];
}

export interface DesktopCoreSyncStatus {
  synced: boolean;
  mode: "l5_cycle" | "l5_hold" | "l5_mixed" | "offline";
  workspace_size?: number;
  held_topics?: string[];
  error?: string;
}

export function defaultDesktopAnticipatoryPrefs(): DesktopAnticipatoryPrefs {
  const switches = {} as Record<DesktopAnticipatoryScenarioId, boolean>;
  for (const sc of DESKTOP_ANTICIPATORY_SCENARIOS) {
    switches[sc.id] = sc.default_enabled;
  }
  return {
    enabled: true,
    daily_max_runs: 3,
    daily_max_tokens: 10_000,
    scenario_switches: switches,
  };
}

export function normalizeDesktopAnticipatoryPrefs(raw: unknown): DesktopAnticipatoryPrefs {
  const base = defaultDesktopAnticipatoryPrefs();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  const swRaw =
    obj.scenario_switches && typeof obj.scenario_switches === "object" && !Array.isArray(obj.scenario_switches)
      ? (obj.scenario_switches as Record<string, unknown>)
      : {};
  const switches = { ...base.scenario_switches };
  for (const sc of DESKTOP_ANTICIPATORY_SCENARIOS) {
    if (typeof swRaw[sc.id] === "boolean") switches[sc.id] = swRaw[sc.id] as boolean;
  }
  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : base.enabled,
    daily_max_runs:
      typeof obj.daily_max_runs === "number" && Number.isFinite(obj.daily_max_runs)
        ? Math.max(1, Math.min(10, Math.round(obj.daily_max_runs)))
        : base.daily_max_runs,
    daily_max_tokens:
      typeof obj.daily_max_tokens === "number" && Number.isFinite(obj.daily_max_tokens)
        ? Math.max(1500, Math.min(50_000, Math.round(obj.daily_max_tokens)))
        : base.daily_max_tokens,
    scenario_switches: switches,
  };
}

export function resolveDesktopCoreV2PrefsPath(overridePath?: string): string {
  if (overridePath) return overridePath;
  const envPath = process.env.EDUPI_CORE_V2_PREFS_PATH?.trim();
  if (envPath) return envPath;
  return path.join(os.homedir(), ".edupi", "desktop-core-v2-prefs.json");
}

export function resolveDesktopCoreV2LedgerPath(overridePath?: string): string {
  if (overridePath) return overridePath;
  const envPath = process.env.EDUPI_CORE_V2_LEDGER_PATH?.trim();
  if (envPath) return envPath;
  return path.join(os.homedir(), ".edupi", "desktop-core-v2-deliveries.json");
}

function writeJsonAtomic(filePath: string, payload: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function readDesktopAnticipatoryPrefs(overridePath?: string): DesktopAnticipatoryPrefs {
  const filePath = resolveDesktopCoreV2PrefsPath(overridePath);
  try {
    if (!fs.existsSync(filePath)) return defaultDesktopAnticipatoryPrefs();
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
    return normalizeDesktopAnticipatoryPrefs(parsed);
  } catch {
    return defaultDesktopAnticipatoryPrefs();
  }
}

export function saveDesktopAnticipatoryPrefs(
  patch: unknown,
  overridePath?: string,
): DesktopAnticipatoryPrefs {
  const filePath = resolveDesktopCoreV2PrefsPath(overridePath);
  const current = readDesktopAnticipatoryPrefs(filePath);
  const raw = patch && typeof patch === "object" && !Array.isArray(patch) ? (patch as Record<string, unknown>) : {};
  const next = normalizeDesktopAnticipatoryPrefs({
    ...current,
    ...raw,
    scenario_switches: {
      ...current.scenario_switches,
      ...(raw.scenario_switches && typeof raw.scenario_switches === "object" && !Array.isArray(raw.scenario_switches)
        ? (raw.scenario_switches as Record<string, unknown>)
        : {}),
    },
  });
  writeJsonAtomic(filePath, next);
  return next;
}

export function readDesktopAnticipatoryLedger(overridePath?: string): DesktopAnticipatoryLedger {
  const filePath = resolveDesktopCoreV2LedgerPath(overridePath);
  try {
    if (!fs.existsSync(filePath)) {
      return { version: 1, daily_usage: {}, deliveries: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<DesktopAnticipatoryLedger>;
    const dailyUsage =
      parsed.daily_usage && typeof parsed.daily_usage === "object" && !Array.isArray(parsed.daily_usage)
        ? parsed.daily_usage
        : {};
    const deliveries = Array.isArray(parsed.deliveries)
      ? parsed.deliveries.filter((item): item is DesktopAnticipatoryDeliveryReceipt =>
        Boolean(item && typeof item === "object" && typeof item.event_key === "string"))
      : [];
    return {
      version: 1,
      daily_usage: dailyUsage,
      deliveries: deliveries.slice(-80),
    };
  } catch {
    return { version: 1, daily_usage: {}, deliveries: [] };
  }
}

export function recordDesktopAnticipatoryDelivery(
  receipt: DesktopAnticipatoryDeliveryReceipt,
  dayKey: string,
  estimatedTokens: number,
  overridePath?: string,
): DesktopAnticipatoryLedger {
  const filePath = resolveDesktopCoreV2LedgerPath(overridePath);
  const ledger = readDesktopAnticipatoryLedger(filePath);
  const prev = ledger.daily_usage[dayKey] || { runs: 0, tokens: 0 };
  const nextLedger: DesktopAnticipatoryLedger = {
    version: 1,
    daily_usage: {
      ...ledger.daily_usage,
      [dayKey]: {
        runs: Math.max(0, Number(prev.runs || 0)) + 1,
        tokens: Math.max(0, Number(prev.tokens || 0)) + Math.max(0, Math.round(estimatedTokens)),
      },
    },
    deliveries: [
      ...ledger.deliveries.filter((row) => row.event_key !== receipt.event_key),
      receipt,
    ].slice(-80),
  };
  writeJsonAtomic(filePath, nextLedger);
  return nextLedger;
}

function beijingTodayIso(nowIso?: string): string {
  if (nowIso) return String(nowIso).slice(0, 10);
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
}

/**
 * Extracts normalized anticipatory events and grounded workspace metadata from Core's
 * authoritative `education_workspace` snapshot using `buildEducationContractFromWorkspace()`.
 */
export function extractDesktopAnticipatoryEventsFromWorkspace(
  workspace: Record<string, unknown>,
  options?: {
    workspacePath?: string;
    snapshotPayload?: Record<string, unknown>;
  },
): {
  events: DesktopAnticipatoryEvent[];
  contract: EducationContract;
  summary: DesktopWorkspaceContextSummary;
} {
  const contract = buildEducationContractFromWorkspace(workspace || {}, {
    workspacePath: options?.workspacePath || "",
    snapshotPayload: options?.snapshotPayload,
  });
  const events: DesktopAnticipatoryEvent[] = [];

  for (let i = 0; i < contract.calendar.length; i += 1) {
    const item = contract.calendar[i];
    if (!item.date || item.dateStatus !== "explicit" || item.preparationStatus === "hold") continue;
    const title = item.name.trim();
    if (!title) continue;
    events.push({
      id: item.id || `cal-${item.date}-${i}`,
      title,
      due_date: item.date,
      source: "calendar",
      ...(item.notes ? { notes: item.notes } : {}),
      ...(item.type ? { event_type: item.type } : {}),
    });
  }

  const executableWorkCaseTaskIds = new Set(
    contract.workCases
      .filter((wc) => wc.taskId && (wc.kind === "teaching_before_class" || wc.kind === "calendar_preparation"))
      .map((wc) => wc.taskId as string),
  );

  for (let i = 0; i < contract.tasks.length; i += 1) {
    const task = contract.tasks[i];
    if (task.boardStage === "done" || task.status === "rejected" || task.deliveryStatus === "completed") continue;
    const due = task.dueDate || task.sourceEventDate;
    const title = (task.title || task.sourceEventName || "").trim();
    if (!due || !title) continue;
    const executableByCorePrep = Boolean(
      task.id && (
        executableWorkCaseTaskIds.has(task.id)
        || (task.trigger === "teaching_before_class" && task.sourceEventId && task.sourceEventDate && task.materialId && task.deliverables.length > 0)
      ),
    );
    events.push({
      id: task.id || `task-${due}-${i}`,
      title,
      due_date: due,
      source: "task",
      ...(task.id ? { task_id: task.id } : {}),
      ...(task.materialId ? { material_id: task.materialId } : {}),
      ...(task.deliverables.length ? { deliverables: task.deliverables } : {}),
      executable_by_core_prep: executableByCorePrep,
    });
  }

  const classNames = [...new Set(
    contract.students
      .map((s) => (typeof s.className === "string" ? s.className.trim() : ""))
      .filter(Boolean),
  )].slice(0, 12);
  const teacherMaterials = contract.teacherMaterials ?? [];
  const materialTitles = teacherMaterials
    .map((m) => (typeof m.title === "string" ? m.title.trim() : ""))
    .filter(Boolean)
    .slice(0, 8);

  return {
    events,
    contract,
    summary: {
      calendar_count: contract.calendar.length,
      task_count: contract.tasks.length,
      student_count: contract.students.length,
      material_count: teacherMaterials.length,
      class_names: classNames,
      material_titles: materialTitles,
    },
  };
}

export function planDesktopAnticipatoryDeliveries(params: {
  nowIso?: string;
  events: DesktopAnticipatoryEvent[];
  prefs?: DesktopAnticipatoryPrefs;
  runsToday?: number;
  tokensToday?: number;
  alreadyDeliveredEventKeys?: string[];
}) {
  const prefs = normalizeDesktopAnticipatoryPrefs(params.prefs);
  const today = beijingTodayIso(params.nowIso);
  const nowMs = Date.parse(`${today}T00:00:00Z`);

  const scheduled: DesktopAnticipatoryScheduledItem[] = [];
  const budget_deferred: Array<Record<string, unknown>> = [];
  const skipped: Array<Record<string, unknown>> = [];
  const deliveredSet = new Set((params.alreadyDeliveredEventKeys || []).map(String));
  let usedRuns = Math.max(0, Number(params.runsToday || 0));
  let usedTokens = Math.max(0, Number(params.tokensToday || 0));

  const seen = new Set<string>();
  const sorted = [...(params.events || [])].sort((a, b) => String(a.due_date || "").localeCompare(String(b.due_date || "")));

  for (const ev of sorted) {
    const title = String(ev.title || "").trim();
    const dueStr = String(ev.due_date || "").slice(0, 10);
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(dueStr)) continue;
    const dueMs = Date.parse(`${dueStr}T00:00:00Z`);
    if (!Number.isFinite(dueMs)) continue;
    const daysUntil = Math.round((dueMs - nowMs) / 86_400_000);
    const sc = DESKTOP_ANTICIPATORY_SCENARIOS.find((s) => s.match_pattern.test(title));
    if (!sc) continue;

    const eventKey = `${sc.id}:${dueStr}:${ev.id}`;
    if (seen.has(eventKey)) continue;
    seen.add(eventKey);

    if (deliveredSet.has(eventKey)) {
      skipped.push({ event_key: eventKey, scenario_id: sc.id, title, due_date: dueStr, reason: "already_ready_for_review" });
      continue;
    }
    if (!prefs.enabled || prefs.scenario_switches[sc.id] === false) {
      skipped.push({ event_key: eventKey, scenario_id: sc.id, title, due_date: dueStr, reason: "scenario_disabled" });
      continue;
    }
    if (daysUntil < 0 || daysUntil > sc.lead_days) {
      skipped.push({
        event_key: eventKey,
        scenario_id: sc.id,
        title,
        due_date: dueStr,
        days_until: daysUntil,
        reason: daysUntil < 0 ? "past_due" : "outside_lead_window",
      });
      continue;
    }
    if (usedRuns + 1 > prefs.daily_max_runs || usedTokens + sc.estimated_tokens > prefs.daily_max_tokens) {
      budget_deferred.push({
        event_key: eventKey,
        scenario_id: sc.id,
        scenario_title: sc.title,
        title,
        due_date: dueStr,
        days_until: daysUntil,
        reason: "daily_budget_exhausted",
      });
      continue;
    }

    usedRuns += 1;
    usedTokens += sc.estimated_tokens;
    scheduled.push({
      event_key: eventKey,
      event_id: ev.id,
      scenario_id: sc.id,
      scenario_title: sc.title,
      title,
      due_date: dueStr,
      days_until: daysUntil,
      lead_days: sc.lead_days,
      estimated_tokens: sc.estimated_tokens,
      output_format: sc.output_format,
      source: ev.source || "calendar",
      ...(ev.notes ? { notes: ev.notes } : {}),
      ...(ev.task_id ? { task_id: ev.task_id } : {}),
      ...(ev.deliverables?.length ? { deliverables: ev.deliverables } : {}),
      ...(ev.executable_by_core_prep ? { executable_by_core_prep: true } : {}),
      status: "ready_to_prebuild",
      requires_teacher_review: true,
      external_send: false,
    });
  }

  return {
    ok: true,
    today,
    prefs,
    budget_state: {
      runs_used: Math.max(0, Number(params.runsToday || 0)),
      runs_planned: scheduled.length,
      daily_max_runs: prefs.daily_max_runs,
      tokens_used: Math.max(0, Number(params.tokensToday || 0)),
      daily_max_tokens: prefs.daily_max_tokens,
    },
    scenarios: DESKTOP_ANTICIPATORY_SCENARIOS.map((sc) => ({
      id: sc.id,
      title: sc.title,
      lead_days: sc.lead_days,
      output_format: sc.output_format,
      summary: sc.summary,
      enabled: prefs.enabled && prefs.scenario_switches[sc.id] !== false,
    })),
    scheduled,
    budget_deferred,
    skipped,
    external_send: false as const,
  };
}

let cachedSandboxStatus: { value: DesktopScienceSandboxStatus; expiresAt: number } | null = null;

function resolvePythonCandidate(): { bin: string; label: string } {
  const custom = process.env.EDUPI_PYTHON_BIN?.trim();
  if (custom && fs.existsSync(custom)) return { bin: custom, label: "EDUPI_PYTHON_BIN" };
  const venvPy = path.join(os.homedir(), ".edupi", "science-venv", "bin", "python3");
  if (fs.existsSync(venvPy)) return { bin: venvPy, label: "~/.edupi/science-venv" };
  return { bin: "python3", label: "system-python3" };
}

function sandboxEnv(): NodeJS.ProcessEnv {
  return {
    PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
    HOME: os.homedir(),
    TMPDIR: os.tmpdir(),
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONIOENCODING: "utf-8",
  } as unknown as NodeJS.ProcessEnv;
}

export function probeDesktopScienceSandbox(forceRefresh = false): DesktopScienceSandboxStatus {
  if (!forceRefresh && cachedSandboxStatus && Date.now() < cachedSandboxStatus.expiresAt) {
    return cachedSandboxStatus.value;
  }
  const checkedAt = new Date().toISOString();
  const { bin, label } = resolvePythonCandidate();
  const probeScript = [
    "import importlib, json",
    "def ver(name):",
    "  try:",
    "    m = importlib.import_module(name)",
    "    return getattr(m, '__version__', 'ok')",
    "  except Exception:",
    "    return None",
    "ort = False",
    "try:",
    "  from ortools.sat.python import cp_model",
    "  ort = True",
    "except Exception:",
    "  ort = False",
    "print(json.dumps({'sympy': ver('sympy'), 'ortools': ort, 'scipy': ver('scipy'), 'docx': ver('docx'), 'openpyxl': ver('openpyxl')}))",
  ].join("\n");

  let packages: DesktopScienceSandboxStatus["packages"] = {
    sympy: null,
    ortools: false,
    scipy: null,
    docx: null,
    openpyxl: null,
  };
  let available = false;

  try {
    const out = execFileSync(bin, ["-c", probeScript], {
      encoding: "utf8",
      timeout: 8_000,
      env: sandboxEnv(),
    }).trim();
    const parsed = JSON.parse(out) as Partial<DesktopScienceSandboxStatus["packages"]>;
    packages = {
      sympy: typeof parsed.sympy === "string" ? parsed.sympy : null,
      ortools: Boolean(parsed.ortools),
      scipy: typeof parsed.scipy === "string" ? parsed.scipy : null,
      docx: typeof parsed.docx === "string" ? parsed.docx : null,
      openpyxl: typeof parsed.openpyxl === "string" ? parsed.openpyxl : null,
    };
    available = Boolean(packages.sympy && packages.ortools && packages.docx);
  } catch {
    available = false;
  }

  const status: DesktopScienceSandboxStatus = {
    checked_at: checkedAt,
    available,
    python_bin_label: label,
    packages,
  };
  cachedSandboxStatus = { value: status, expiresAt: Date.now() + 60_000 };
  return status;
}

function buildGroundedDraftDocumentModel(
  item: DesktopAnticipatoryScheduledItem,
  workspaceSummary?: DesktopWorkspaceContextSummary,
) {
  const scenario = DESKTOP_ANTICIPATORY_SCENARIOS.find((s) => s.id === item.scenario_id);
  const generatedAt = new Date().toISOString();
  const classesText = workspaceSummary?.class_names?.length
    ? workspaceSummary.class_names.join("、")
    : "待教师确认（工作区尚未登记班级）";
  const materialsText = workspaceSummary?.material_titles?.length
    ? workspaceSummary.material_titles.join("；")
    : "待教师补充或关联已有备课材料";
  const deliverablesText = item.deliverables?.length
    ? item.deliverables.join("、")
    : scenario?.title || item.scenario_title;

  return {
    title: `${item.title} — 提前备好待审包`,
    subtitle: `${item.scenario_title} · 截止 ${item.due_date}（提前 ${item.days_until} 天预备）`,
    notice: "本地待审草稿（external_send=false，绝不自动外发给家长或外部通道）。未核实的学生个体数据留空待教师确认，不虚构任何姓名或成绩。",
    metadata: [
      ["事项名称", item.title],
      ["场景分类", item.scenario_title],
      ["截止日期", `${item.due_date}（距离截止 ${item.days_until} 天）`],
      ["事件来源", item.source === "task" ? "教学节奏任务" : "校历节点"],
      ["关联交付物", deliverablesText],
      ["生成时间", generatedAt],
      ["审核状态", "待教师审阅确认（仅本地保存）"],
    ],
    sections: [
      {
        heading: "一、真实工作区上下文摘要",
        bullets: [
          `当前工作区已登记校历节点 ${workspaceSummary?.calendar_count ?? 0} 项、待办任务 ${workspaceSummary?.task_count ?? 0} 项、学生档案 ${workspaceSummary?.student_count ?? 0} 人、教学材料 ${workspaceSummary?.material_count ?? 0} 份。`,
          `涉及班级：${classesText}`,
          `可用参考材料：${materialsText}`,
          ...(item.notes ? [`校历备注：${item.notes}`] : []),
        ],
      },
      {
        heading: "二、课前 / 会前核心准备核对清单",
        bullets: [...(scenario?.checklist || ["核对事实证据与数据来源", "教师审阅确认后再投入使用"])],
      },
      {
        heading: "三、待教师补充与最终定稿区",
        bullets: [
          "重点教学目标或本次沟通核心结论：[请教师按本班真实情况填写]",
          "需特别关注或个别跟进的对象与事项：[基于真实档案补充，切勿混档]",
          "最终定稿与使用时间确认：[复核通过后即可打印或归档]",
        ],
      },
    ],
  };
}

export function renderAndVerifyDesktopAnticipatoryArtifact(params: {
  dataRoot: string;
  item: DesktopAnticipatoryScheduledItem;
  workspaceSummary?: DesktopWorkspaceContextSummary;
  preferMarkdown?: boolean;
}): {
  absolutePath: string;
  relativePath: string;
  format: "docx" | "md";
  sizeBytes: number;
  verifiedReadback: boolean;
  verifiedParagraphs: number;
} {
  const outputDir = path.join(params.dataRoot, "教学产物", "提前备好");
  fs.mkdirSync(outputDir, { recursive: true });
  const hash = crypto.createHash("sha256").update(params.item.event_key).digest("hex").slice(0, 8);
  const safeBase = `${params.item.due_date}-${params.item.scenario_id}-${hash}`;
  const model = buildGroundedDraftDocumentModel(params.item, params.workspaceSummary);
  const sandbox = params.preferMarkdown ? null : probeDesktopScienceSandbox(false);

  if (!params.preferMarkdown && sandbox?.packages.docx) {
    const outPath = path.join(outputDir, `${safeBase}.docx`);
    const { bin } = resolvePythonCandidate();
    const pyScript = [
      "import json, sys, os",
      "from docx import Document",
      "out_path = sys.argv[1]",
      "data = json.loads(sys.argv[2])",
      "doc = Document()",
      "doc.add_heading(data['title'], level=0)",
      "doc.add_paragraph(data['subtitle'])",
      "doc.add_paragraph(data['notice'])",
      "table = doc.add_table(rows=1, cols=2)",
      "hdr = table.rows[0].cells",
      "hdr[0].text = '字段'",
      "hdr[1].text = '内容'",
      "for k, v in data['metadata']:",
      "  row = table.add_row().cells",
      "  row[0].text = str(k)",
      "  row[1].text = str(v)",
      "for sec in data['sections']:",
      "  doc.add_heading(sec['heading'], level=1)",
      "  for b in sec['bullets']:",
      "    doc.add_paragraph(str(b), style='List Bullet')",
      "tmp_path = out_path + '.tmp'",
      "doc.save(tmp_path)",
      "os.replace(tmp_path, out_path)",
      "verify = Document(out_path)",
      "paras = [p.text.strip() for p in verify.paragraphs if p.text.strip()]",
      "assert len(paras) >= 5, 'docx_readback_too_short'",
      "assert data['title'] in paras[0], 'docx_readback_title_mismatch'",
      "print(json.dumps({'ok': True, 'paragraphs': len(paras), 'size_bytes': os.path.getsize(out_path)}))",
    ].join("\n");

    try {
      const stdout = execFileSync(bin, ["-c", pyScript, outPath, JSON.stringify(model)], {
        encoding: "utf8",
        timeout: 15_000,
        env: sandboxEnv(),
      }).trim();
      const parsed = JSON.parse(stdout) as { ok?: boolean; paragraphs?: number; size_bytes?: number };
      const stat = fs.statSync(outPath);
      if (parsed.ok && stat.isFile() && stat.size > 0) {
        return {
          absolutePath: outPath,
          relativePath: path.relative(params.dataRoot, outPath),
          format: "docx",
          sizeBytes: stat.size,
          verifiedReadback: true,
          verifiedParagraphs: Number(parsed.paragraphs || 0),
        };
      }
    } catch {
      // Fall back to deterministic Markdown artifact with independent readback below.
    }
  }

  const mdPath = path.join(outputDir, `${safeBase}.md`);
  const lines = [
    `# ${model.title}`,
    "",
    `> ${model.subtitle}`,
    `> ${model.notice}`,
    "",
    "| 字段 | 内容 |",
    "| --- | --- |",
    ...model.metadata.map(([k, v]) => `| ${k} | ${String(v).replaceAll("|", "\\|")} |`),
    "",
    ...model.sections.flatMap((sec) => [
      `## ${sec.heading}`,
      "",
      ...sec.bullets.map((b) => `- ${b}`),
      "",
    ]),
  ];
  const content = `${lines.join("\n").trimEnd()}\n`;
  const tmpPath = `${mdPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, "utf8");
  fs.renameSync(tmpPath, mdPath);
  const readback = fs.readFileSync(mdPath, "utf8");
  const stat = fs.statSync(mdPath);
  const nonEmptyLines = readback.split("\n").map((l) => l.trim()).filter(Boolean);
  const verifiedReadback = stat.isFile() && stat.size > 0 && readback.includes(model.title);

  return {
    absolutePath: mdPath,
    relativePath: path.relative(params.dataRoot, mdPath),
    format: "md",
    sizeBytes: stat.size,
    verifiedReadback,
    verifiedParagraphs: nonEmptyLines.length,
  };
}

export async function runDesktopAnticipatoryExecution(params: {
  dataRoot: string;
  events: DesktopAnticipatoryEvent[];
  workspaceSummary?: DesktopWorkspaceContextSummary;
  eventKey?: string;
  nowIso?: string;
  prefsFilePath?: string;
  ledgerFilePath?: string;
  preferMarkdown?: boolean;
  startCoreTaskPrep?: (taskId: string) => Promise<{ state: string; error?: string | null }>;
  registerArtifact?: (input: { filePath: string; sessionId: string; taskId?: string | null }) => Promise<{ artifact_id?: string; relative_path?: string } | null>;
}): Promise<{
  ok: boolean;
  today: string;
  executed: DesktopAnticipatoryDeliveryReceipt[];
  skipped_reason: string | null;
  plan: ReturnType<typeof planDesktopAnticipatoryDeliveries>;
  ledger: DesktopAnticipatoryLedger;
}> {
  const today = beijingTodayIso(params.nowIso);
  const prefs = readDesktopAnticipatoryPrefs(params.prefsFilePath);
  let ledger = readDesktopAnticipatoryLedger(params.ledgerFilePath);
  const todayUsage = ledger.daily_usage[today] || { runs: 0, tokens: 0 };
  const alreadyDelivered = ledger.deliveries.map((d) => d.event_key);

  const plan = planDesktopAnticipatoryDeliveries({
    nowIso: today,
    events: params.events,
    prefs,
    runsToday: todayUsage.runs,
    tokensToday: todayUsage.tokens,
    alreadyDeliveredEventKeys: alreadyDelivered,
  });

  if (!prefs.enabled) {
    return {
      ok: true,
      today,
      executed: [],
      skipped_reason: "anticipatory_disabled",
      plan,
      ledger,
    };
  }

  const targets = params.eventKey
    ? plan.scheduled.filter((item) => item.event_key === params.eventKey)
    : plan.scheduled;

  if (targets.length === 0) {
    const reason = params.eventKey
      ? (alreadyDelivered.includes(params.eventKey)
        ? "already_ready_for_review"
        : plan.budget_deferred.some((d) => d.event_key === params.eventKey)
          ? "daily_budget_exhausted"
          : "event_not_scheduled")
      : plan.budget_deferred.length > 0
        ? "daily_budget_exhausted"
        : "no_due_events";
    return {
      ok: true,
      today,
      executed: [],
      skipped_reason: reason,
      plan,
      ledger,
    };
  }

  const executed: DesktopAnticipatoryDeliveryReceipt[] = [];
  for (const item of targets) {
    let receipt: DesktopAnticipatoryDeliveryReceipt | null = null;
    if (item.executable_by_core_prep && item.task_id && params.startCoreTaskPrep) {
      try {
        const prep = await params.startCoreTaskPrep(item.task_id);
        if (prep.state !== "error") {
          receipt = {
            event_key: item.event_key,
            scenario_id: item.scenario_id,
            scenario_title: item.scenario_title,
            title: item.title,
            due_date: item.due_date,
            execution_mode: "core_prepare_task",
            artifact_id: null,
            relative_path: null,
            format: "core_task",
            size_bytes: 0,
            verified_readback: true,
            verified_paragraphs: 0,
            task_id: item.task_id,
            generated_at: new Date().toISOString(),
            requires_teacher_review: true,
            external_send: false,
          };
        }
      } catch {
        // Fall through to grounded local artifact generation & Core artifact registration.
      }
    }
    if (!receipt) {
      const rendered = renderAndVerifyDesktopAnticipatoryArtifact({
        dataRoot: params.dataRoot,
        item,
        workspaceSummary: params.workspaceSummary,
        preferMarkdown: params.preferMarkdown,
      });
      if (!rendered.verifiedReadback || rendered.sizeBytes <= 0) {
        throw new Error(`提前备好文件读回校验失败: ${item.title}`);
      }
      let registered: { artifact_id?: string; relative_path?: string } | null = null;
      if (params.registerArtifact) {
        registered = await params.registerArtifact({
          filePath: rendered.absolutePath,
          sessionId: "core-v2-anticipatory",
          taskId: item.task_id || null,
        });
      }
      receipt = {
        event_key: item.event_key,
        scenario_id: item.scenario_id,
        scenario_title: item.scenario_title,
        title: item.title,
        due_date: item.due_date,
        execution_mode: rendered.format === "docx" ? "local_docx_artifact" : "local_markdown_artifact",
        artifact_id: typeof registered?.artifact_id === "string" ? registered.artifact_id : null,
        relative_path: typeof registered?.relative_path === "string" ? registered.relative_path : rendered.relativePath,
        format: rendered.format,
        size_bytes: rendered.sizeBytes,
        verified_readback: rendered.verifiedReadback,
        verified_paragraphs: rendered.verifiedParagraphs,
        task_id: item.task_id || null,
        generated_at: new Date().toISOString(),
        requires_teacher_review: true,
        external_send: false,
      };
    }

    ledger = recordDesktopAnticipatoryDelivery(receipt, today, item.estimated_tokens, params.ledgerFilePath);
    executed.push(receipt);
  }

  const finalUsage = ledger.daily_usage[today] || { runs: 0, tokens: 0 };
  const updatedPlan = planDesktopAnticipatoryDeliveries({
    nowIso: today,
    events: params.events,
    prefs,
    runsToday: finalUsage.runs,
    tokensToday: finalUsage.tokens,
    alreadyDeliveredEventKeys: ledger.deliveries.map((d) => d.event_key),
  });

  return {
    ok: true,
    today,
    executed,
    skipped_reason: null,
    plan: updatedPlan,
    ledger,
  };
}

export function buildDesktopCoreV2Snapshot(options?: {
  prefsFilePath?: string;
  ledgerFilePath?: string;
  nowIso?: string;
  events?: DesktopAnticipatoryEvent[];
  workspaceSummary?: DesktopWorkspaceContextSummary | null;
  educationSnapshotConnected?: boolean;
  coreSync?: DesktopCoreSyncStatus | null;
  forceProbeRefresh?: boolean;
  skipPythonProbe?: boolean;
}) {
  const manifest = loadEduPiCompatManifest();
  const today = beijingTodayIso(options?.nowIso);
  const prefs = readDesktopAnticipatoryPrefs(options?.prefsFilePath);
  const ledger = readDesktopAnticipatoryLedger(options?.ledgerFilePath);
  const todayUsage = ledger.daily_usage[today] || { runs: 0, tokens: 0 };
  const plan = planDesktopAnticipatoryDeliveries({
    nowIso: today,
    events: options?.events || [],
    prefs,
    runsToday: todayUsage.runs,
    tokensToday: todayUsage.tokens,
    alreadyDeliveredEventKeys: ledger.deliveries.map((d) => d.event_key),
  });
  const scienceSandbox = options?.skipPythonProbe
    ? null
    : probeDesktopScienceSandbox(Boolean(options?.forceProbeRefresh));

  return {
    ok: true,
    core_commit: manifest.core_runtime.core_commit,
    runtime_schema_hash: manifest.core_runtime.runtime_schema_hash,
    microkernel: {
      adr: "ADR-072",
      extension: "./extensions/edupi_kernel.ts",
      configured_extensions: 1,
      context_hooks: 1,
      skill_protocol_mode: "full_untruncated_idf",
      gvr_dual_speed: true,
      tools: CORE_V2_MICROKERNEL_TOOLS,
    },
    science_sandbox: scienceSandbox,
    workspace_scan: {
      connected: Boolean(options?.educationSnapshotConnected),
      calendar_count: options?.workspaceSummary?.calendar_count ?? 0,
      task_count: options?.workspaceSummary?.task_count ?? 0,
      student_count: options?.workspaceSummary?.student_count ?? 0,
      material_count: options?.workspaceSummary?.material_count ?? 0,
    },
    core_sync: options?.coreSync ?? null,
    anticipatory: {
      ...plan,
      deliveries: [...ledger.deliveries].reverse().slice(0, 20),
    },
    external_send: false as const,
    fact_write: false as const,
  };
}
