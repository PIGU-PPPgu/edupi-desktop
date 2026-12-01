import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadEduPiCompatManifest } from "./edupi-bridge-manifest";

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
  return path.join(os.homedir(), ".edupi", "desktop-core-v2-prefs.json");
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
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
  return next;
}

export function planDesktopAnticipatoryDeliveries(params: {
  nowIso?: string;
  events: DesktopAnticipatoryEvent[];
  prefs?: DesktopAnticipatoryPrefs;
  runsToday?: number;
  tokensToday?: number;
}) {
  const prefs = normalizeDesktopAnticipatoryPrefs(params.prefs);
  const today = String(params.nowIso || new Date(Date.now() + 8 * 3600_000).toISOString()).slice(0, 10);
  const nowMs = Date.parse(`${today}T00:00:00Z`);

  const scheduled: Array<Record<string, unknown>> = [];
  const budget_deferred: Array<Record<string, unknown>> = [];
  const skipped: Array<Record<string, unknown>> = [];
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
      scenario_id: sc.id,
      scenario_title: sc.title,
      title,
      due_date: dueStr,
      days_until: daysUntil,
      lead_days: sc.lead_days,
      output_format: sc.output_format,
      source: ev.source || "calendar",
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
      runs_used: usedRuns,
      daily_max_runs: prefs.daily_max_runs,
      tokens_used: usedTokens,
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
      env: {
        PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
        HOME: os.homedir(),
        TMPDIR: os.tmpdir(),
        PYTHONDONTWRITEBYTECODE: "1",
        PYTHONIOENCODING: "utf-8",
      } as unknown as NodeJS.ProcessEnv,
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

export function buildDesktopCoreV2Snapshot(options?: {
  prefsFilePath?: string;
  events?: DesktopAnticipatoryEvent[];
  forceProbeRefresh?: boolean;
  skipPythonProbe?: boolean;
}) {
  const manifest = loadEduPiCompatManifest();
  const prefs = readDesktopAnticipatoryPrefs(options?.prefsFilePath);
  const plan = planDesktopAnticipatoryDeliveries({
    events: options?.events || [],
    prefs,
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
    anticipatory: plan,
    external_send: false as const,
    fact_write: false as const,
  };
}
