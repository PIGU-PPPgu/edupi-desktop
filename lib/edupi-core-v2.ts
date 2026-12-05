import crypto from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadEduPiCompatManifest } from "./edupi-bridge-manifest";
import { resolveEduPiDataRoot } from "./edupi-core-root";
import { buildEducationContractFromWorkspace, type EducationContract } from "./edupi-education-contract";
import {
  CORE_V2_MICROKERNEL_EXTENSION_RELATIVE_PATH,
  inspectEducationMicrokernel,
} from "./edupi-runtime";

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
  { id: "edu_math_verify", label: "理科验算与课时核查", summary: "符号求解方程/方程组/不等式、分步推演抓错及试卷分值/课时总计" },
  { id: "edu_class_diagnose", label: "学情认知诊断", summary: "追踪知识点掌握度、定位前置薄弱链与班级增值分析" },
  { id: "edu_class_optimize", label: "排座与均衡分组", summary: "按身高、视力与避让约束求解 0 违约排座与均衡分组" },
  { id: "edu_verify_and_repair", label: "自动核验与校准", summary: "核查防串档、数据幻觉、评语雷同度与不当措辞并限轮返工" },
  { id: "edu_artifact_deliver", label: "文档渲染与提前备稿", summary: "生成并独立回读核验真实 Word/Excel/PPT 成品，仅本地待审绝不外发" },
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
  generation_brief: string;
}

export const DESKTOP_ANTICIPATORY_SCENARIOS: readonly DesktopAnticipatoryScenarioSpec[] = [
  {
    id: "term_student_reports",
    title: "期末学生发展报告与评语",
    lead_days: 7,
    estimated_tokens: 3200,
    output_format: "docx",
    summary: "截止前 7 天汇总真实班级档案、核查零串档评语并产出待审 Word",
    default_enabled: true,
    match_pattern: /(期末|学期总结|学生发展报告|评语截止|综合素质评价|成绩单评语)/u,
    generation_brief: "读取工作区真实学生档案、观察记录与成绩数据，逐生撰写差异化期末发展评语（严禁串档与虚构成绩，缺失个体数据明确标注待补充），使用 edupi_make_document 产出可打印待审 Word。",
  },
  {
    id: "parent_meeting_pack",
    title: "家长会发言稿与班情包",
    lead_days: 5,
    estimated_tokens: 2400,
    output_format: "docx",
    summary: "家长会前 5 天生成完整发言稿、班情亮点与家校协同提纲，绝不自动外发",
    default_enabled: true,
    match_pattern: /(家长会|家校开放日|家长开放日)/u,
    generation_brief: "读取工作区班级概况、校历备注与近期教学材料，撰写可直接用于现场发言的家长会发言稿、阶段亮点回顾与家校协同建议（不公开个体隐私排名），使用 edupi_make_document 生成待审 Word。",
  },
  {
    id: "open_lesson_prep",
    title: "公开课 / 教研课教案与课件",
    lead_days: 3,
    estimated_tokens: 2800,
    output_format: "docx",
    summary: "公开课前 3 天结合教材材料生成分层教案、板书结构与核验例题",
    default_enabled: true,
    match_pattern: /(公开课|示范课|赛课|教研课|观摩课|汇报课)/u,
    generation_brief: "读取工作区关联教材、课标与教学重点，生成完整公开课分层教案（含教学目标、重难点、时间分配、板书设计、探究问题链及核对过答案的例题/变式题），使用 edupi_make_document 生成待审 Word。",
  },
  {
    id: "exam_analysis_pack",
    title: "月考 / 期中质量分析包",
    lead_days: 2,
    estimated_tokens: 2200,
    output_format: "docx",
    summary: "考后汇报前 2 天基于真实数据完成薄弱点诊断与分层讲评清单",
    default_enabled: true,
    match_pattern: /(月考|期中|质量分析|段考|联考|考情分析)/u,
    generation_brief: "读取工作区考试材料、成绩与学情记录，完成失分知识点诊断、分层讲评顺序与巩固变式练习（附逐题核验答案；未提供具体分数时不虚构数字），使用 edupi_make_document 生成待审 Word。",
  },
  {
    id: "next_day_lesson_pack",
    title: "次日核心课学案与随堂小练",
    lead_days: 1,
    estimated_tokens: 1600,
    output_format: "docx",
    summary: "提前 1 天结合课表与材料生成导学案与核对版随堂小测",
    default_enabled: true,
    match_pattern: /(新授课|复习课|讲评课|专题课|导学案|随堂小练)/u,
    generation_brief: "读取工作区教材与近期授课进度，生成次日课堂导学案与分层随堂小练（每题给出完整核验解答），使用 edupi_make_document 生成可直接打印的待审 Word。",
  },
] as const;

export interface DesktopAnticipatoryPrefs {
  enabled: boolean;
  daily_max_runs: number;
  daily_max_tokens: number;
  scenario_switches: Record<DesktopAnticipatoryScenarioId, boolean>;
}

export const DESKTOP_SCIENCE_SANDBOX_WHITELIST_PACKAGES = [
  "sympy",
  "scipy",
  "ortools",
  "python-docx",
  "openpyxl",
  "python-pptx",
] as const;

export type DesktopScienceSandboxPackageName = (typeof DESKTOP_SCIENCE_SANDBOX_WHITELIST_PACKAGES)[number];

export interface DesktopScienceSandboxStatus {
  checked_at: string;
  available: boolean;
  full_office_ready: boolean;
  python_bin_label: string;
  missing_packages: DesktopScienceSandboxPackageName[];
  packages: {
    sympy: string | null;
    ortools: boolean;
    scipy: string | null;
    docx: string | null;
    openpyxl: string | null;
    pptx: string | null;
  };
}

export interface DesktopScienceSandboxInstallResult {
  ok: boolean;
  in_progress?: boolean;
  override_conflict?: boolean;
  venv_dir_label: string;
  installed_packages: readonly DesktopScienceSandboxPackageName[];
  sandbox?: DesktopScienceSandboxStatus;
  error?: string;
  external_send: false;
}

export interface DesktopAnticipatoryTeachingScope {
  classId: string;
  subject: string;
  grantId?: string | null;
}

export interface DesktopAnticipatoryEvent {
  id: string;
  title: string;
  due_date: string;
  source?: "calendar" | "task";
  notes?: string;
  event_type?: string;
  task_id?: string;
  source_event_id?: string;
  material_id?: string;
  deliverables?: string[];
  class_id?: string;
  subject?: string;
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
  source_event_id?: string;
  material_id?: string;
  deliverables?: string[];
  executable_by_core_prep?: boolean;
  status: "ready_to_prebuild";
  requires_teacher_review: true;
  external_send: false;
}

export interface DesktopAnticipatoryPendingDispatch {
  event_key: string;
  scenario_id: DesktopAnticipatoryScenarioId;
  scenario_title: string;
  title: string;
  due_date: string;
  day_key: string;
  estimated_tokens: number;
  execution_mode: "core_prepare_task" | "agent_computer_job";
  status: "dispatching" | "queued" | "running";
  task_id: string | null;
  source_event_id: string | null;
  job_id: string | null;
  batch_id?: string | null;
  owner_pid?: number | null;
  dispatched_at: string;
  requires_teacher_review: true;
  external_send: false;
}

export interface DesktopAnticipatoryDeliveryReceipt {
  event_key: string;
  scenario_id: DesktopAnticipatoryScenarioId;
  scenario_title: string;
  title: string;
  due_date: string;
  execution_mode: "core_prepare_task" | "agent_computer_job";
  artifact_id: string;
  relative_path: string;
  format: string;
  size_bytes: number;
  verified_readback: true;
  task_id: string | null;
  source_event_id: string | null;
  job_id: string | null;
  generated_at: string;
  requires_teacher_review: true;
  external_send: false;
}

export interface DesktopAnticipatoryLedger {
  version: 2;
  data_root_hash?: string | null;
  daily_usage: Record<string, { runs: number; tokens: number }>;
  pending_dispatches: DesktopAnticipatoryPendingDispatch[];
  deliveries: DesktopAnticipatoryDeliveryReceipt[];
}

export interface DesktopWorkspaceContextSummary {
  calendar_count: number;
  task_count: number;
  student_count: number;
  material_count: number;
  class_names: string[];
  material_titles: string[];
  material_ids: string[];
}

export interface DesktopCoreSyncStatus {
  synced: boolean;
  mode: "l5_cycle" | "l5_hold" | "l5_mixed" | "offline";
  workspace_size?: number;
  held_topics?: string[];
  error?: string;
}

export interface CoreGeneratedArtifactSummary {
  artifact_id: string;
  relative_path: string;
  available?: boolean;
  size_bytes: number;
  task_id?: string | null;
}

export interface CoreAgentComputerJobSummary {
  job_id: string;
  idempotency_key?: string;
  status: string;
  artifacts?: Array<{ artifact_id?: string; kind?: string; relative_path?: string }>;
  error?: string | null;
}

const READY_WORK_STATES = new Set(["draft_ready", "accepted", "modified", "completed"]);
const SAFE_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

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

function hashDataRootPath(canonicalPath: string): string {
  return `sha256:${crypto.createHash("sha256").update(canonicalPath, "utf8").digest("hex")}`;
}

function resolveCoreV2DataRootIdentity(dataRoot?: string | null): {
  root: string | null;
  hash: string | null;
} {
  const raw = (dataRoot ?? process.env.EDUPI_DATA_ROOT ?? "").trim();
  if (!raw) return { root: null, hash: null };
  try {
    const resolved = resolveEduPiDataRoot({ configuredRoot: raw });
    return { root: resolved.root, hash: hashDataRootPath(resolved.root) };
  } catch {
    return { root: null, hash: hashDataRootPath(path.resolve(raw)) };
  }
}

export function resolveDesktopCoreV2PrefsPath(overridePath?: string, dataRoot?: string | null): string {
  if (overridePath) return overridePath;
  const envPath = process.env.EDUPI_CORE_V2_PREFS_PATH?.trim();
  if (envPath) return envPath;
  const identity = resolveCoreV2DataRootIdentity(dataRoot);
  if (identity.root) {
    return path.join(identity.root, ".edupi", "desktop", "core-v2-prefs.json");
  }
  if (identity.hash) {
    return path.join(os.homedir(), ".edupi", "workspaces", identity.hash.slice(7, 23), "desktop-core-v2-prefs.json");
  }
  return path.join(os.homedir(), ".edupi", "desktop-core-v2-prefs.json");
}

export function resolveDesktopCoreV2LedgerPath(overridePath?: string, dataRoot?: string | null): string {
  if (overridePath) return overridePath;
  const envPath = process.env.EDUPI_CORE_V2_LEDGER_PATH?.trim();
  if (envPath) return envPath;
  const identity = resolveCoreV2DataRootIdentity(dataRoot);
  if (identity.root) {
    return path.join(identity.root, ".edupi", "desktop", "core-v2-deliveries.json");
  }
  if (identity.hash) {
    return path.join(os.homedir(), ".edupi", "workspaces", identity.hash.slice(7, 23), "desktop-core-v2-deliveries.json");
  }
  return path.join(os.homedir(), ".edupi", "desktop-core-v2-deliveries.json");
}

function writeJsonAtomic(filePath: string, payload: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

const sharedMutex = globalThis as typeof globalThis & {
  __edupiCoreV2Locks?: Map<string, Promise<void>>;
  __edupiCoreV2LiveBatches?: Set<string>;
};
const inProcessLocks = (sharedMutex.__edupiCoreV2Locks ||= new Map<string, Promise<void>>());
const liveDispatchBatches = (sharedMutex.__edupiCoreV2LiveBatches ||= new Set<string>());

function isOwnerPidDefinitelyDead(pid: unknown): boolean {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === "ESRCH";
  }
}

async function acquireFileLock(lockPath: string, timeoutMs = 5_000): Promise<() => void> {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 });
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      const fd = fs.openSync(lockPath, "wx", 0o600);
      fs.writeSync(fd, `${process.pid}:${Date.now()}\n`);
      fs.closeSync(fd);
      return () => {
        try { fs.unlinkSync(lockPath); } catch { /* already released */ }
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== "EEXIST") throw error;
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > 30_000) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error("提前备好执行锁超时，请稍后重试");
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
  }
}

export async function withAnticipatoryExecutionLock<T>(
  ledgerFilePath: string,
  fn: () => Promise<T> | T,
): Promise<T> {
  const key = path.resolve(ledgerFilePath);
  const previous = inProcessLocks.get(key) || Promise.resolve();
  let releaseInProcess!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseInProcess = resolve;
  });
  const tail = previous.then(() => gate);
  inProcessLocks.set(key, tail);

  await previous;
  let releaseFile: (() => void) | null = null;
  try {
    releaseFile = await acquireFileLock(`${key}.lock`);
    return await fn();
  } finally {
    releaseFile?.();
    releaseInProcess();
    if (inProcessLocks.get(key) === tail) {
      inProcessLocks.delete(key);
    }
  }
}

export function readDesktopAnticipatoryPrefs(overridePath?: string, dataRoot?: string | null): DesktopAnticipatoryPrefs {
  const filePath = resolveDesktopCoreV2PrefsPath(overridePath, dataRoot);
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
  dataRoot?: string | null,
): DesktopAnticipatoryPrefs {
  const filePath = resolveDesktopCoreV2PrefsPath(overridePath, dataRoot);
  const current = readDesktopAnticipatoryPrefs(filePath, dataRoot);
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

export function readDesktopAnticipatoryLedger(overridePath?: string, dataRoot?: string | null): DesktopAnticipatoryLedger {
  const identity = resolveCoreV2DataRootIdentity(dataRoot);
  const filePath = resolveDesktopCoreV2LedgerPath(overridePath, dataRoot);
  const emptyLedger: DesktopAnticipatoryLedger = {
    version: 2,
    ...(identity.hash ? { data_root_hash: identity.hash } : {}),
    daily_usage: {},
    pending_dispatches: [],
    deliveries: [],
  };
  try {
    if (!fs.existsSync(filePath)) {
      return emptyLedger;
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<DesktopAnticipatoryLedger>;
    if (
      identity.hash
      && typeof parsed.data_root_hash === "string"
      && parsed.data_root_hash.length > 0
      && parsed.data_root_hash !== identity.hash
    ) {
      return emptyLedger;
    }
    const dailyUsage =
      parsed.daily_usage && typeof parsed.daily_usage === "object" && !Array.isArray(parsed.daily_usage)
        ? parsed.daily_usage
        : {};
    const pendingDispatches = Array.isArray(parsed.pending_dispatches)
      ? parsed.pending_dispatches.filter((item): item is DesktopAnticipatoryPendingDispatch =>
        Boolean(item && typeof item === "object" && typeof item.event_key === "string"))
      : [];
    // Only preserve deliveries backed by a verified, non-empty artifact.
    const deliveries = Array.isArray(parsed.deliveries)
      ? parsed.deliveries.filter((item): item is DesktopAnticipatoryDeliveryReceipt =>
        Boolean(
          item
          && typeof item === "object"
          && typeof item.event_key === "string"
          && typeof item.artifact_id === "string"
          && item.artifact_id.length > 0
          && typeof item.relative_path === "string"
          && item.relative_path.length > 0
          && typeof item.size_bytes === "number"
          && item.size_bytes > 0
          && item.verified_readback === true,
        ))
      : [];
    return {
      version: 2,
      ...(identity.hash
        ? { data_root_hash: identity.hash }
        : typeof parsed.data_root_hash === "string" && parsed.data_root_hash
          ? { data_root_hash: parsed.data_root_hash }
          : {}),
      daily_usage: dailyUsage,
      pending_dispatches: pendingDispatches.slice(-80),
      deliveries: deliveries.slice(-80),
    };
  } catch {
    return emptyLedger;
  }
}

function saveDesktopAnticipatoryLedger(
  ledger: DesktopAnticipatoryLedger,
  overridePath?: string,
  dataRoot?: string | null,
): DesktopAnticipatoryLedger {
  const identity = resolveCoreV2DataRootIdentity(dataRoot);
  const filePath = resolveDesktopCoreV2LedgerPath(overridePath, dataRoot);
  const normalized: DesktopAnticipatoryLedger = {
    version: 2,
    ...(identity.hash
      ? { data_root_hash: identity.hash }
      : ledger.data_root_hash
        ? { data_root_hash: ledger.data_root_hash }
        : {}),
    daily_usage: ledger.daily_usage,
    pending_dispatches: ledger.pending_dispatches.slice(-80),
    deliveries: ledger.deliveries.slice(-80),
  };
  writeJsonAtomic(filePath, normalized);
  return normalized;
}

function adjustDayUsage(
  usageMap: Record<string, { runs: number; tokens: number }>,
  dayKey: string,
  deltaRuns: number,
  deltaTokens: number,
): Record<string, { runs: number; tokens: number }> {
  const prev = usageMap[dayKey] || { runs: 0, tokens: 0 };
  return {
    ...usageMap,
    [dayKey]: {
      runs: Math.max(0, Number(prev.runs || 0) + deltaRuns),
      tokens: Math.max(0, Number(prev.tokens || 0) + Math.round(deltaTokens)),
    },
  };
}

function beijingTodayIso(nowIso?: string): string {
  if (nowIso) return String(nowIso).slice(0, 10);
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function stableFallbackEventId(prefix: "cal" | "task", date: string, title: string, extra?: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${prefix}\0${date}\0${title.trim()}\0${(extra || "").trim()}`, "utf8")
    .digest("hex")
    .slice(0, 12);
  return `${prefix}-${date}-${digest}`;
}

function isSyntheticCalendarId(value: string | null | undefined): boolean {
  return Boolean(value && /^cal-\d{4}-\d{2}-\d{2}-(?:\d+|[a-f0-9]{12})$/.test(value));
}

export function matchesDesktopAnticipatoryScope(
  event: Pick<DesktopAnticipatoryEvent, "class_id" | "subject">,
  scope: DesktopAnticipatoryTeachingScope,
): boolean {
  const scopeClass = scope.classId.trim();
  const scopeSubject = scope.subject.trim();
  if (!scopeClass || !scopeSubject) return false;
  const eventClass = nonEmptyString(event.class_id);
  const eventSubject = nonEmptyString(event.subject);
  return eventClass === scopeClass && eventSubject === scopeSubject;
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
    authorizedScope?: DesktopAnticipatoryTeachingScope | null;
    teacherMaterials?: Array<{
      material_id?: string | null;
      title?: string | null;
      class_id?: string | null;
      subject?: string | null;
    }> | null;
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
  const authorizedScope = options?.authorizedScope ?? null;

  const rawCalendarEntries = Array.isArray(workspace?.calendar)
    ? workspace.calendar.filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object" && !Array.isArray(entry)))
    : [];
  const rawTaskEntries = Array.isArray(workspace?.tasks)
    ? workspace.tasks.filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object" && !Array.isArray(entry)))
    : [];
  const rawCalendarById = new Map<string, Record<string, unknown>>();
  for (const rec of rawCalendarEntries) {
    const id = nonEmptyString(rec.id) || nonEmptyString(rec.event_id);
    if (id) rawCalendarById.set(id, rec);
  }
  const rawTaskById = new Map<string, Record<string, unknown>>();
  for (const rec of rawTaskEntries) {
    const id = nonEmptyString(rec.id) || nonEmptyString(rec.task_id);
    if (id) rawTaskById.set(id, rec);
  }
  type ScopedMaterialMeta = {
    material_id: string;
    title: string;
    class_id: string | null;
    subject: string | null;
  };
  const materialById = new Map<string, ScopedMaterialMeta>();
  const registerRawMaterials = (entries: unknown) => {
    if (!Array.isArray(entries)) return;
    for (const raw of entries) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const rec = raw as Record<string, unknown>;
      const materialId = nonEmptyString(rec.material_id) || nonEmptyString(rec.id);
      if (!materialId) continue;
      const existing = materialById.get(materialId);
      materialById.set(materialId, {
        material_id: materialId,
        title: nonEmptyString(rec.title) || existing?.title || "",
        class_id: nonEmptyString(rec.class_id) || nonEmptyString(rec.classId) || existing?.class_id || null,
        subject: nonEmptyString(rec.subject) || existing?.subject || null,
      });
    }
  };
  registerRawMaterials(workspace?.material_candidates);
  registerRawMaterials(workspace?.materials);
  registerRawMaterials(workspace?.teacher_materials);
  registerRawMaterials(contract.teacherMaterials);
  registerRawMaterials(options?.teacherMaterials);
  const teacherMaterials = [...materialById.values()];
  const timetableBySlotId = new Map<string, Record<string, unknown>>();
  for (const slot of contract.timetable || []) {
    if (!slot || typeof slot !== "object" || Array.isArray(slot)) continue;
    const rec = slot as Record<string, unknown>;
    const slotId = nonEmptyString(rec.slot_id) || nonEmptyString(rec.id);
    if (slotId) timetableBySlotId.set(slotId, rec);
  }

  const workCaseByTaskId = new Map(
    contract.workCases
      .filter((wc) => Boolean(wc.taskId))
      .map((wc) => [wc.taskId as string, wc]),
  );
  const excludedWorkCaseStates = new Set(["held", "rejected", "draft_ready", "accepted", "modified", "completed"]);
  const executableWorkCaseTaskIds = new Set(
    contract.workCases
      .filter((wc) => wc.taskId && (wc.kind === "teaching_before_class" || wc.kind === "calendar_preparation"))
      .map((wc) => wc.taskId as string),
  );

  const isCalendarEntryEligible = (item: EducationContract["calendar"][number]): boolean =>
    Boolean(item.date && item.dateStatus === "explicit" && item.preparationStatus !== "hold" && item.confidence !== "inferred");

  const calendarById = new Map<string, EducationContract["calendar"][number]>();
  const calendarByDateName = new Map<string, EducationContract["calendar"][number][]>();
  const calendarByName = new Map<string, EducationContract["calendar"][number][]>();
  for (const item of contract.calendar) {
    if (item.id) calendarById.set(item.id, item);
    const title = item.name.trim();
    if (title) {
      const byName = calendarByName.get(title) || [];
      byName.push(item);
      calendarByName.set(title, byName);
      if (item.date) {
        const key = `${item.date}::${title}`;
        const byDateName = calendarByDateName.get(key) || [];
        byDateName.push(item);
        calendarByDateName.set(key, byDateName);
      }
    }
  }

  // Deduplicate calendar entries that already have a linked preparation task (even if that
  // linked task is currently held, rejected, or completed) so both share one preparation identity.
  const linkedCalendarIds = new Set<string>();
  const linkedCalendarDateTitles = new Set<string>();
  for (const task of contract.tasks) {
    if (task.sourceEventId) linkedCalendarIds.add(task.sourceEventId);
    const linkedDate = task.sourceEventDate || task.dueDate;
    const linkedName = (task.sourceEventName || "").trim();
    if (linkedDate && linkedName) linkedCalendarDateTitles.add(`${linkedDate}::${linkedName}`);
  }

  for (let i = 0; i < contract.calendar.length; i += 1) {
    const item = contract.calendar[i];
    if (!isCalendarEntryEligible(item)) continue;
    const title = item.name.trim();
    if (!title) continue;
    if (item.id && linkedCalendarIds.has(item.id)) continue;
    if (linkedCalendarDateTitles.has(`${item.date}::${title}`)) continue;
    const rawCal = (item.id ? rawCalendarById.get(item.id) : undefined)
      || (rawCalendarEntries[i] && typeof rawCalendarEntries[i] === "object" && !Array.isArray(rawCalendarEntries[i])
        ? (rawCalendarEntries[i] as Record<string, unknown>)
        : undefined);
    const eventClassId = nonEmptyString(rawCal?.class_id) || nonEmptyString(rawCal?.classId);
    const eventSubject = nonEmptyString(rawCal?.subject);
    const candidate: DesktopAnticipatoryEvent = {
      id: item.id || stableFallbackEventId("cal", item.date!, title, item.type || ""),
      title,
      due_date: item.date!,
      source: "calendar",
      ...(item.id ? { source_event_id: item.id } : {}),
      ...(item.notes ? { notes: item.notes } : {}),
      ...(item.type ? { event_type: item.type } : {}),
      ...(eventClassId ? { class_id: eventClassId } : {}),
      ...(eventSubject ? { subject: eventSubject } : {}),
    };
    if (authorizedScope && !matchesDesktopAnticipatoryScope(candidate, authorizedScope)) continue;
    events.push(candidate);
  }

  for (let i = 0; i < contract.tasks.length; i += 1) {
    const task = contract.tasks[i];
    if (
      task.boardStage === "done"
      || task.status === "hold"
      || task.status === "rejected"
      || task.deliveryStatus === "completed"
    ) {
      continue;
    }
    const workCase = task.id ? workCaseByTaskId.get(task.id) : undefined;
    if (workCase && excludedWorkCaseStates.has(workCase.currentState)) {
      continue;
    }
    // Propagate held/unconfirmed calendar status to linked preparation tasks so automatic
    // generation never bypasses a source calendar entry's hold or pending-review state.
    const linkedCalendarById = task.sourceEventId ? calendarById.get(task.sourceEventId) : undefined;
    if (linkedCalendarById && !isCalendarEntryEligible(linkedCalendarById)) {
      continue;
    }
    if (
      workCase?.sourceIds?.some((sourceId) => {
        const entry = calendarById.get(sourceId);
        return Boolean(entry && !isCalendarEntryEligible(entry));
      })
    ) {
      continue;
    }
    if (!linkedCalendarById) {
      const linkedDate = task.sourceEventDate || task.dueDate;
      const linkedName = (task.sourceEventName || "").trim();
      if (linkedName) {
        const matchesTaskScope = (entry: EducationContract["calendar"][number]) =>
          !task.sourceEventId || !entry.id || entry.id === task.sourceEventId;
        const matchedByDateName = linkedDate
          ? (calendarByDateName.get(`${linkedDate}::${linkedName}`) || []).filter(matchesTaskScope)
          : [];
        if (matchedByDateName.some((entry) => !isCalendarEntryEligible(entry))) {
          continue;
        }
        if (matchedByDateName.length === 0) {
          const matchedByName = (calendarByName.get(linkedName) || []).filter(matchesTaskScope);
          if (matchedByName.length > 0 && matchedByName.every((entry) => !isCalendarEntryEligible(entry))) {
            continue;
          }
        }
      }
    }
    const due = task.dueDate || task.sourceEventDate;
    const title = (task.title || task.sourceEventName || "").trim();
    if (!due || !title) continue;
    const rawTask = (task.id ? rawTaskById.get(task.id) : undefined)
      || (rawTaskEntries[i] && typeof rawTaskEntries[i] === "object" && !Array.isArray(rawTaskEntries[i])
        ? (rawTaskEntries[i] as Record<string, unknown>)
        : undefined);
    const linkedMaterial = task.materialId ? materialById.get(task.materialId) : undefined;
    const linkedSlot = task.sourceEventId ? timetableBySlotId.get(task.sourceEventId) : undefined;
    const linkedRawCal = task.sourceEventId ? rawCalendarById.get(task.sourceEventId) : undefined;
    const taskClassId = nonEmptyString(rawTask?.class_id)
      || nonEmptyString(rawTask?.classId)
      || nonEmptyString(linkedMaterial?.class_id)
      || nonEmptyString(linkedSlot?.class_id)
      || nonEmptyString(linkedRawCal?.class_id)
      || nonEmptyString(linkedRawCal?.classId);
    const taskSubject = nonEmptyString(rawTask?.subject)
      || nonEmptyString(linkedMaterial?.subject)
      || nonEmptyString(linkedSlot?.subject)
      || nonEmptyString(linkedRawCal?.subject);
    const executableByCorePrep = Boolean(
      task.id && (
        executableWorkCaseTaskIds.has(task.id)
        || (task.trigger === "teaching_before_class" && task.sourceEventId && task.sourceEventDate && task.materialId && task.deliverables.length > 0)
      ),
    );
    const candidate: DesktopAnticipatoryEvent = {
      id: task.id || stableFallbackEventId("task", due, title, task.sourceEventName || ""),
      title,
      due_date: due,
      source: "task",
      ...(task.id ? { task_id: task.id } : {}),
      ...(task.sourceEventId ? { source_event_id: task.sourceEventId } : {}),
      ...(task.materialId ? { material_id: task.materialId } : {}),
      ...(task.deliverables.length ? { deliverables: task.deliverables } : {}),
      ...(taskClassId ? { class_id: taskClassId } : {}),
      ...(taskSubject ? { subject: taskSubject } : {}),
      executable_by_core_prep: executableByCorePrep,
    };
    if (authorizedScope && !matchesDesktopAnticipatoryScope(candidate, authorizedScope)) continue;
    events.push(candidate);
  }

  const classNames = authorizedScope
    ? [...new Set(
        (contract.timetable || [])
          .filter((slot) => nonEmptyString((slot as Record<string, unknown>)?.class_id) === authorizedScope.classId.trim())
          .map((slot) => nonEmptyString((slot as Record<string, unknown>)?.class_name) || authorizedScope.classId.trim())
          .concat(authorizedScope.classId.trim())
          .filter(Boolean),
      )].slice(0, 2)
    : [...new Set(
        contract.students
          .map((s) => (typeof s.className === "string" ? s.className.trim() : ""))
          .filter(Boolean),
      )].slice(0, 12);
  const scopedMaterials = authorizedScope
    ? teacherMaterials.filter((m) =>
      nonEmptyString(m.class_id) === authorizedScope.classId.trim()
      && nonEmptyString(m.subject) === authorizedScope.subject.trim())
    : teacherMaterials;
  const materialTitles = scopedMaterials
    .map((m) => (typeof m.title === "string" ? m.title.trim() : ""))
    .filter(Boolean)
    .slice(0, 8);
  const materialIds = scopedMaterials
    .map((m) => (typeof m.material_id === "string" ? m.material_id.trim() : ""))
    .filter((id) => SAFE_REF_PATTERN.test(id))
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
      material_ids: materialIds,
    },
  };
}

export function buildAnticipatoryAgentInstructions(
  item: DesktopAnticipatoryScheduledItem,
  workspaceSummary?: DesktopWorkspaceContextSummary,
): string {
  const scenario = DESKTOP_ANTICIPATORY_SCENARIOS.find((s) => s.id === item.scenario_id);
  const lines = [
    `请为即将到来的教学事项生成可直接审阅使用的真实成品文件：`,
    `- 事项名称：${item.title}`,
    `- 场景类型：${item.scenario_title}`,
    `- 截止日期：${item.due_date}（距离截止 ${item.days_until} 天）`,
    ...(item.task_id ? [`- 关联任务标识：${item.task_id}`] : []),
    ...(item.source_event_id ? [`- 关联校历节点标识：${item.source_event_id}`] : []),
    ...(item.notes ? [`- 校历备注：${item.notes}`] : []),
    ...(item.deliverables?.length ? [`- 目标交付物：${item.deliverables.join("、")}`] : []),
    ...(workspaceSummary?.class_names?.length ? [`- 工作区已登记班级：${workspaceSummary.class_names.join("、")}`] : []),
    ...(workspaceSummary?.material_titles?.length ? [`- 请先读取并结合以下已有备课材料：${workspaceSummary.material_titles.join("；")}`] : []),
    `- 生成要求：${scenario?.generation_brief || "结合工作区已有真实材料生成完整内容并产出待审文档。"}`,
    `- 硬性安全底线：严禁虚构不存在的学生姓名或成绩（缺失事实须明确留白待教师确认）；严禁任何外发操作（external_send=false），仅保存为本地待审成品。`,
  ];
  return lines.join("\n").slice(0, 12_000);
}

/**
 * Reconciles in-flight `pending_dispatches` against real Core workCases, agent-computer jobs,
 * and registered generated-artifacts. A dispatch is promoted to `deliveries` ONLY when a real,
 * available, non-empty artifact exists. Failed/canceled runs are cleared and refunded for retry.
 */
export interface CoreKernelRunSummary {
  trigger_id: string;
  fire_key?: string;
  status: string;
  error_code?: string | null;
}

export async function reconcileDesktopAnticipatoryLedger(params: {
  contract?: Pick<EducationContract, "workCases"> & Partial<Pick<EducationContract, "tasks">> | null;
  agentJobs?: CoreAgentComputerJobSummary[] | null;
  artifacts?: CoreGeneratedArtifactSummary[] | null;
  refreshArtifacts?: () => Promise<CoreGeneratedArtifactSummary[] | null>;
  kernelRuns?: CoreKernelRunSummary[] | null;
  bindArtifactToTask?: (input: {
    relativePath: string;
    taskId: string;
    sessionId: string;
  }) => Promise<CoreGeneratedArtifactSummary | null>;
  ledgerFilePath?: string;
  dataRoot?: string | null;
}): Promise<{
  ledger: DesktopAnticipatoryLedger;
  promoted: DesktopAnticipatoryDeliveryReceipt[];
  released: DesktopAnticipatoryPendingDispatch[];
}> {
  const ledgerPath = resolveDesktopCoreV2LedgerPath(params.ledgerFilePath, params.dataRoot);
  const initialLedger = readDesktopAnticipatoryLedger(ledgerPath, params.dataRoot);
  if (initialLedger.pending_dispatches.length === 0) {
    return { ledger: initialLedger, promoted: [], released: [] };
  }

  const indexArtifacts = (list: CoreGeneratedArtifactSummary[] | null | undefined) => {
    const validById = new Map<string, CoreGeneratedArtifactSummary>();
    const validByPath = new Map<string, CoreGeneratedArtifactSummary>();
    const allById = new Map<string, CoreGeneratedArtifactSummary>();
    const allByPath = new Map<string, CoreGeneratedArtifactSummary>();
    for (const art of list || []) {
      if (art.artifact_id) allById.set(art.artifact_id, art);
      if (art.relative_path) allByPath.set(art.relative_path, art);
      if (art.available === false || !(art.size_bytes > 0)) continue;
      if (art.artifact_id) validById.set(art.artifact_id, art);
      if (art.relative_path) validByPath.set(art.relative_path, art);
    }
    return { validById, validByPath, allById, allByPath };
  };

  let effectiveArtifacts = params.artifacts;
  let refreshedAfterCompletion = false;
  const preJobById = new Map((params.agentJobs || []).map((job) => [job.job_id, job]));

  // If a completed job references artifacts missing from an earlier artifact snapshot (e.g.
  // completion/registration raced with artifact listing), refresh artifacts strictly AFTER
  // observing completion before binding or deciding an output is missing.
  if (params.refreshArtifacts) {
    const preIndex = indexArtifacts(effectiveArtifacts);
    const needsRefresh = initialLedger.pending_dispatches.some((dispatch) => {
      if (dispatch.execution_mode !== "agent_computer_job" || !dispatch.job_id) return false;
      const job = preJobById.get(dispatch.job_id);
      if (!job || job.status !== "completed" || !(job.artifacts?.length)) return false;
      return !job.artifacts.some((ref) =>
        (ref.artifact_id && preIndex.validById.has(ref.artifact_id))
        || (ref.relative_path && preIndex.validByPath.has(ref.relative_path)),
      );
    });
    if (needsRefresh) {
      try {
        effectiveArtifacts = await params.refreshArtifacts();
        refreshedAfterCompletion = Array.isArray(effectiveArtifacts);
      } catch {
        effectiveArtifacts = null;
      }
    }
  }

  // Bind any completed task-originated agent-computer artifacts back to their originating task_id
  // outside the ledger lock so EduPiTaskWorkspace (`file.task_id === task.id`) always sees them.
  const boundArtifacts = new Map<string, CoreGeneratedArtifactSummary>();
  if (params.bindArtifactToTask && Array.isArray(effectiveArtifacts)) {
    const { validById: preArtifactById, validByPath: preArtifactByPath } = indexArtifacts(effectiveArtifacts);
    for (const dispatch of initialLedger.pending_dispatches) {
      if (dispatch.execution_mode !== "agent_computer_job" || !dispatch.job_id || !dispatch.task_id) continue;
      const job = preJobById.get(dispatch.job_id);
      if (!job || job.status !== "completed") continue;
      const matched = (job.artifacts || [])
        .map((ref) => (ref.artifact_id ? preArtifactById.get(ref.artifact_id) : undefined)
          || (ref.relative_path ? preArtifactByPath.get(ref.relative_path) : undefined))
        .find((art): art is CoreGeneratedArtifactSummary => Boolean(art));
      if (!matched || matched.task_id === dispatch.task_id) continue;
      try {
        const rebound = await params.bindArtifactToTask({
          relativePath: matched.relative_path,
          taskId: dispatch.task_id,
          sessionId: `background-${dispatch.job_id}`,
        });
        if (rebound && rebound.task_id === dispatch.task_id && rebound.available !== false && rebound.size_bytes > 0) {
          boundArtifacts.set(dispatch.event_key, rebound);
        }
      } catch {
        // Leave pending so binding retries on next reconciliation instead of promoting an unbound file.
      }
    }
  }

  return withAnticipatoryExecutionLock(ledgerPath, () => {
    const ledger = readDesktopAnticipatoryLedger(ledgerPath, params.dataRoot);
    if (ledger.pending_dispatches.length === 0) {
      return { ledger, promoted: [], released: [] };
    }

    const artifactsAvailable = Array.isArray(effectiveArtifacts);
    const {
      validById: artifactById,
      validByPath: artifactByPath,
      allById: allArtifactById,
      allByPath: allArtifactByPath,
    } = indexArtifacts(effectiveArtifacts);

    const workCaseByTaskId = new Map((params.contract?.workCases || []).filter((wc) => wc.taskId).map((wc) => [wc.taskId as string, wc]));
    const taskById = new Map((params.contract?.tasks || []).filter((t) => t.id).map((t) => [t.id as string, t]));
    const kernelRuns = params.kernelRuns || [];
    const jobById = new Map((params.agentJobs || []).map((job) => [job.job_id, job]));

    const remainingPending: DesktopAnticipatoryPendingDispatch[] = [];
    const promoted: DesktopAnticipatoryDeliveryReceipt[] = [];
    const released: DesktopAnticipatoryPendingDispatch[] = [];
    let dailyUsage = { ...ledger.daily_usage };
    let deliveries = [...ledger.deliveries];
    let changed = false;

    for (const dispatch of ledger.pending_dispatches) {
      if (dispatch.status === "dispatching") {
        // Never reap a reservation actively owned by a live dispatch batch in this process.
        if (dispatch.batch_id && liveDispatchBatches.has(dispatch.batch_id)) {
          remainingPending.push(dispatch);
          continue;
        }
        const sameProcessOrphan = Boolean(
          dispatch.batch_id
          && typeof dispatch.owner_pid === "number"
          && dispatch.owner_pid === process.pid
          && !liveDispatchBatches.has(dispatch.batch_id),
        );
        const ownerProcessDead = isOwnerPidDefinitelyDead(dispatch.owner_pid);
        const ageMs = Date.now() - Date.parse(dispatch.dispatched_at || "");
        const hasLiveForeignOwner = typeof dispatch.owner_pid === "number"
          && Number.isInteger(dispatch.owner_pid)
          && dispatch.owner_pid > 0
          && dispatch.owner_pid !== process.pid
          && !ownerProcessDead;
        const staleLimitMs = hasLiveForeignOwner ? 10 * 60_000 : 120_000;
        const staleLease = Number.isFinite(ageMs) && ageMs > staleLimitMs;
        if (sameProcessOrphan || ownerProcessDead || staleLease) {
          dailyUsage = adjustDayUsage(dailyUsage, dispatch.day_key, -1, -dispatch.estimated_tokens);
          released.push(dispatch);
          changed = true;
          continue;
        }
        remainingPending.push(dispatch);
        continue;
      }

      if (dispatch.execution_mode === "core_prepare_task" && dispatch.task_id) {
        const workCase = workCaseByTaskId.get(dispatch.task_id);
        if (workCase && READY_WORK_STATES.has(workCase.currentState)) {
          const matchedArtifact = workCase.artifactIds
            .map((id) => artifactById.get(id))
            .find((art): art is CoreGeneratedArtifactSummary => Boolean(art));
          if (matchedArtifact) {
            const ext = path.extname(matchedArtifact.relative_path).replace(/^\./, "").toLowerCase() || "docx";
            const receipt: DesktopAnticipatoryDeliveryReceipt = {
              event_key: dispatch.event_key,
              scenario_id: dispatch.scenario_id,
              scenario_title: dispatch.scenario_title,
              title: dispatch.title,
              due_date: dispatch.due_date,
              execution_mode: "core_prepare_task",
              artifact_id: matchedArtifact.artifact_id,
              relative_path: matchedArtifact.relative_path,
              format: ext,
              size_bytes: matchedArtifact.size_bytes,
              verified_readback: true,
              task_id: dispatch.task_id,
              source_event_id: dispatch.source_event_id ?? null,
              job_id: null,
              generated_at: new Date().toISOString(),
              requires_teacher_review: true,
              external_send: false,
            };
            deliveries = [...deliveries.filter((d) => d.event_key !== receipt.event_key), receipt];
            promoted.push(receipt);
            changed = true;
            continue;
          }
        }
        const task = taskById.get(dispatch.task_id);
        const expectedFireKey = task ? `task:${task.id}:r${task.revision}` : null;
        const hasKernelPreflightFailure = kernelRuns.some((run) =>
          run.trigger_id === "g1_prepare_task"
          && (run.status === "failed" || run.status === "needs_review")
          && (expectedFireKey
            ? run.fire_key === expectedFireKey
            : typeof run.fire_key === "string" && run.fire_key.startsWith(`task:${dispatch.task_id}:`)),
        );
        if (
          (workCase && (workCase.currentState === "failed" || workCase.currentState === "rejected"))
          || (hasKernelPreflightFailure && (!workCase || !READY_WORK_STATES.has(workCase.currentState)))
        ) {
          dailyUsage = adjustDayUsage(dailyUsage, dispatch.day_key, -1, -dispatch.estimated_tokens);
          released.push(dispatch);
          changed = true;
          continue;
        }
        remainingPending.push(dispatch);
        continue;
      }

      if (dispatch.execution_mode === "agent_computer_job" && dispatch.job_id) {
        const job = jobById.get(dispatch.job_id);
        if (!job) {
          remainingPending.push(dispatch);
          continue;
        }
        if (job.status === "completed") {
          const matchedArtifact = boundArtifacts.get(dispatch.event_key)
            || (job.artifacts || [])
              .map((ref) => (ref.artifact_id ? artifactById.get(ref.artifact_id) : undefined)
                || (ref.relative_path ? artifactByPath.get(ref.relative_path) : undefined))
              .find((art): art is CoreGeneratedArtifactSummary => Boolean(art));
          if (matchedArtifact) {
            if (dispatch.task_id && matchedArtifact.task_id !== dispatch.task_id) {
              // Do not promote an unbound artifact for a task-originated job; retry binding next pass.
              remainingPending.push(dispatch);
              continue;
            }
            const ext = path.extname(matchedArtifact.relative_path).replace(/^\./, "").toLowerCase() || "docx";
            const receipt: DesktopAnticipatoryDeliveryReceipt = {
              event_key: dispatch.event_key,
              scenario_id: dispatch.scenario_id,
              scenario_title: dispatch.scenario_title,
              title: dispatch.title,
              due_date: dispatch.due_date,
              execution_mode: "agent_computer_job",
              artifact_id: matchedArtifact.artifact_id,
              relative_path: matchedArtifact.relative_path,
              format: ext,
              size_bytes: matchedArtifact.size_bytes,
              verified_readback: true,
              task_id: dispatch.task_id,
              source_event_id: dispatch.source_event_id ?? null,
              job_id: dispatch.job_id,
              generated_at: new Date().toISOString(),
              requires_teacher_review: true,
              external_send: false,
            };
            deliveries = [...deliveries.filter((d) => d.event_key !== receipt.event_key), receipt];
            promoted.push(receipt);
            changed = true;
            continue;
          }
          const jobRefs = job.artifacts || [];
          const explicitlyInvalidInListing = jobRefs.length > 0 && jobRefs.every((ref) => {
            const raw = (ref.artifact_id ? allArtifactById.get(ref.artifact_id) : undefined)
              || (ref.relative_path ? allArtifactByPath.get(ref.relative_path) : undefined);
            return Boolean(raw && (raw.available === false || !(raw.size_bytes > 0)));
          });
          if (!artifactsAvailable || (jobRefs.length > 0 && !explicitlyInvalidInListing && !refreshedAfterCompletion)) {
            // Artifact listing was unavailable or may predate registration of this completed job's
            // output; preserve pending dispatch so a fresh post-completion pass can verify/bind it.
            remainingPending.push(dispatch);
            continue;
          }
          // Confirmed post-completion lookup (or zero/unavailable outputs) -> release & refund.
          dailyUsage = adjustDayUsage(dailyUsage, dispatch.day_key, -1, -dispatch.estimated_tokens);
          released.push(dispatch);
          changed = true;
          continue;
        }
        if (job.status === "failed" || job.status === "canceled") {
          dailyUsage = adjustDayUsage(dailyUsage, dispatch.day_key, -1, -dispatch.estimated_tokens);
          released.push(dispatch);
          changed = true;
          continue;
        }
        const nextStatus = job.status === "running" ? "running" : "queued";
        if (dispatch.status !== nextStatus) {
          remainingPending.push({ ...dispatch, status: nextStatus });
          changed = true;
        } else {
          remainingPending.push(dispatch);
        }
        continue;
      }

      remainingPending.push(dispatch);
    }

    const nextLedger: DesktopAnticipatoryLedger = changed
      ? saveDesktopAnticipatoryLedger({
          version: 2,
          daily_usage: dailyUsage,
          pending_dispatches: remainingPending,
          deliveries,
        }, ledgerPath, params.dataRoot)
      : ledger;

    return { ledger: nextLedger, promoted, released };
  });
}

export function planDesktopAnticipatoryDeliveries(params: {
  nowIso?: string;
  events: DesktopAnticipatoryEvent[];
  prefs?: DesktopAnticipatoryPrefs;
  runsToday?: number;
  tokensToday?: number;
  alreadyDeliveredEventKeys?: string[];
  pendingEventKeys?: string[];
}) {
  const prefs = normalizeDesktopAnticipatoryPrefs(params.prefs);
  const today = beijingTodayIso(params.nowIso);
  const nowMs = Date.parse(`${today}T00:00:00Z`);

  const scheduled: DesktopAnticipatoryScheduledItem[] = [];
  const budget_deferred: Array<Record<string, unknown>> = [];
  const skipped: Array<Record<string, unknown>> = [];
  const deliveredSet = new Set((params.alreadyDeliveredEventKeys || []).map(String));
  const pendingSet = new Set((params.pendingEventKeys || []).map(String));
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
    if (pendingSet.has(eventKey)) {
      skipped.push({ event_key: eventKey, scenario_id: sc.id, title, due_date: dueStr, reason: "preparation_in_progress" });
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

    const eventSource = ev.source || "calendar";
    const resolvedSourceEventId = ev.source_event_id
      || (eventSource === "calendar" && ev.id && !isSyntheticCalendarId(ev.id) ? ev.id : undefined);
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
      source: eventSource,
      ...(ev.notes ? { notes: ev.notes } : {}),
      ...(ev.task_id ? { task_id: ev.task_id } : {}),
      ...(resolvedSourceEventId ? { source_event_id: resolvedSourceEventId } : {}),
      ...(ev.material_id ? { material_id: ev.material_id } : {}),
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

function sameExecutablePath(a: string, b: string): boolean {
  // Resolve directory symlinks (e.g. macOS /tmp -> /private/tmp) WITHOUT dereferencing
  // the executable basename itself, because a Python venv's bin/python3 is a symlink to
  // the base interpreter and Python relies on the unresolved symlink path to locate pyvenv.cfg.
  const normalizePythonPath = (p: string): string => {
    const abs = path.resolve(p);
    try {
      return path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs));
    } catch {
      return abs;
    }
  };
  return normalizePythonPath(a) === normalizePythonPath(b);
}

function defaultManagedVenvPython(): string {
  return path.join(os.homedir(), ".edupi", "science-venv", "bin", "python3");
}

function resolvePythonCandidate(): { bin: string; label: string } {
  const venvPy = defaultManagedVenvPython();
  const custom = process.env.EDUPI_PYTHON_BIN?.trim();
  if (custom && fs.existsSync(custom)) {
    return {
      bin: custom,
      label: sameExecutablePath(custom, venvPy) ? "~/.edupi/science-venv" : "EDUPI_PYTHON_BIN",
    };
  }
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
    PYTHONWARNINGS: "ignore",
  } as unknown as NodeJS.ProcessEnv;
}

function probePythonCandidate(candidate: { bin: string; label: string }): DesktopScienceSandboxStatus {
  const checkedAt = new Date().toISOString();
  const { bin, label } = candidate;
  const probeScript = [
    "import importlib.metadata as md, importlib.util as iu, json",
    "def pkg_ver(mod_name, dist_name):",
    "  try:",
    "    if iu.find_spec(mod_name) is None:",
    "      return None",
    "    return md.version(dist_name)",
    "  except Exception:",
    "    return 'ok'",
    "def has_mod(mod_name):",
    "  try:",
    "    return iu.find_spec(mod_name) is not None",
    "  except Exception:",
    "    return False",
    "print(json.dumps({'sympy': pkg_ver('sympy', 'sympy'), 'ortools': has_mod('ortools.sat.python.cp_model'), 'scipy': pkg_ver('scipy', 'scipy'), 'docx': pkg_ver('docx', 'python-docx'), 'openpyxl': pkg_ver('openpyxl', 'openpyxl'), 'pptx': pkg_ver('pptx', 'python-pptx')}))",
  ].join("\n");

  let packages: DesktopScienceSandboxStatus["packages"] = {
    sympy: null,
    ortools: false,
    scipy: null,
    docx: null,
    openpyxl: null,
    pptx: null,
  };
  let available = false;

  try {
    const out = execFileSync(bin, ["-c", probeScript], {
      encoding: "utf8",
      timeout: 15_000,
      env: sandboxEnv(),
    }).trim();
    const jsonLine = out.split(/\r?\n/).filter(Boolean).at(-1) || out;
    const parsed = JSON.parse(jsonLine) as Partial<DesktopScienceSandboxStatus["packages"]>;
    packages = {
      sympy: typeof parsed.sympy === "string" ? parsed.sympy : null,
      ortools: Boolean(parsed.ortools),
      scipy: typeof parsed.scipy === "string" ? parsed.scipy : null,
      docx: typeof parsed.docx === "string" ? parsed.docx : null,
      openpyxl: typeof parsed.openpyxl === "string" ? parsed.openpyxl : null,
      pptx: typeof parsed.pptx === "string" ? parsed.pptx : null,
    };
    available = Boolean(packages.sympy && packages.ortools && packages.docx);
  } catch {
    available = false;
  }

  const missing_packages: DesktopScienceSandboxPackageName[] = [];
  if (!packages.sympy) missing_packages.push("sympy");
  if (!packages.scipy) missing_packages.push("scipy");
  if (!packages.ortools) missing_packages.push("ortools");
  if (!packages.docx) missing_packages.push("python-docx");
  if (!packages.openpyxl) missing_packages.push("openpyxl");
  if (!packages.pptx) missing_packages.push("python-pptx");

  const full_office_ready = available && missing_packages.length === 0;
  return {
    checked_at: checkedAt,
    available,
    full_office_ready,
    python_bin_label: label,
    missing_packages,
    packages,
  };
}

export function probeDesktopScienceSandbox(forceRefresh = false): DesktopScienceSandboxStatus {
  if (!forceRefresh && cachedSandboxStatus && Date.now() < cachedSandboxStatus.expiresAt) {
    return cachedSandboxStatus.value;
  }
  const status = probePythonCandidate(resolvePythonCandidate());
  cachedSandboxStatus = { value: status, expiresAt: Date.now() + (status.full_office_ready ? 60_000 : 5_000) };
  return status;
}

const sandboxGlobal = globalThis as typeof globalThis & { __edupiScienceSandboxInstalling?: boolean };

function sandboxInstallEnv(): NodeJS.ProcessEnv {
  const base = sandboxEnv() as Record<string, string | undefined>;
  const proxyKeys = [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
  ] as const;
  for (const key of proxyKeys) {
    const val = process.env[key]?.trim();
    if (val) base[key] = val;
  }
  base.PIP_DISABLE_PIP_VERSION_CHECK = "1";
  base.PIP_NO_INPUT = "1";
  return base as unknown as NodeJS.ProcessEnv;
}

function resolveBasePythonCandidates(): string[] {
  const found: string[] = [];
  for (const candidate of [
    "/opt/homebrew/bin/python3",
    "/opt/homebrew/bin/python3.13",
    "/opt/homebrew/bin/python3.12",
    "/opt/homebrew/bin/python3.11",
    "/opt/homebrew/bin/python3.10",
    "/usr/local/bin/python3",
    "/usr/local/bin/python3.13",
    "/usr/local/bin/python3.12",
    "/usr/local/bin/python3.11",
    "/usr/local/bin/python3.10",
    "/usr/bin/python3",
  ]) {
    if (fs.existsSync(candidate)) found.push(candidate);
  }
  return found.length > 0 ? found : ["python3"];
}

const PYTHON_310_CHECK_SCRIPT =
  "import sys; print(f'{sys.version_info[0]}.{sys.version_info[1]}'); sys.exit(0 if sys.version_info >= (3, 10) else 2)";

const VENV_READY_CHECK_SCRIPT =
  "import importlib.util as iu, sys; ok_ver = sys.version_info >= (3, 10); has_pip = (iu.find_spec('pip') is not None and iu.find_spec('pip.__main__') is not None); print(f'{sys.version_info[0]}.{sys.version_info[1]}:{\"pip\" if has_pip else \"no-pip\"}'); sys.exit(0 if ok_ver else 2)";

function defaultExecFileAsync(
  file: string,
  args: readonly string[],
  options: { timeout: number; env: NodeJS.ProcessEnv },
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      {
        encoding: "utf8",
        timeout: options.timeout,
        maxBuffer: 2 * 1024 * 1024,
        env: options.env,
      },
      (error, stdout, stderr) => {
        if (error) {
          const detail = (stderr || stdout || error.message || "执行失败").trim().slice(-400);
          reject(new Error(detail));
          return;
        }
        resolve({ stdout: String(stdout || ""), stderr: String(stderr || "") });
      },
    );
  });
}

/**
 * Controlled local-only installer for the fixed EduPi Python science & Office sandbox
 * (~/.edupi/science-venv). Strictly enforces:
 * - fixed immutable whitelist of 6 packages (no user-supplied package names or pip flags),
 * - fixed target venv directory under HOME (overridable only via test DI),
 * - single-flight concurrency lock preventing overlapping pip/venv mutations,
 * - execFile without shell interpolation + credential-scrubbed environment.
 */
export async function installDesktopScienceSandbox(options?: {
  venvDir?: string;
  basePythonBin?: string;
  runExecFile?: typeof defaultExecFileAsync;
  probeFn?: (forceRefresh?: boolean) => DesktopScienceSandboxStatus;
}): Promise<DesktopScienceSandboxInstallResult> {
  const venvLabel = "~/.edupi/science-venv";
  if (sandboxGlobal.__edupiScienceSandboxInstalling) {
    return {
      ok: false,
      in_progress: true,
      venv_dir_label: venvLabel,
      installed_packages: [...DESKTOP_SCIENCE_SANDBOX_WHITELIST_PACKAGES],
      error: "本地科学算法沙箱正在安装中，请稍候完成后再刷新。",
      external_send: false,
    };
  }

  sandboxGlobal.__edupiScienceSandboxInstalling = true;
  try {
    const venvDir = options?.venvDir
      ? path.resolve(options.venvDir)
      : path.join(os.homedir(), ".edupi", "science-venv");
    const venvPython = path.join(venvDir, "bin", "python3");
    const run = options?.runExecFile ?? defaultExecFileAsync;
    const env = sandboxInstallEnv();

    // 0. If EDUPI_PYTHON_BIN overrides the managed venv with a different interpreter,
    // refuse before mutating ~/.edupi/science-venv so installation and verification
    // never target mismatched interpreters (and we never mutate external environments).
    const customPython = process.env.EDUPI_PYTHON_BIN?.trim();
    if (customPython && fs.existsSync(customPython) && !sameExecutablePath(customPython, venvPython)) {
      cachedSandboxStatus = null;
      const current = options?.probeFn ? options.probeFn(true) : probeDesktopScienceSandbox(true);
      return {
        ok: false,
        override_conflict: true,
        venv_dir_label: venvLabel,
        installed_packages: [...DESKTOP_SCIENCE_SANDBOX_WHITELIST_PACKAGES],
        sandbox: current,
        error: "当前已通过 EDUPI_PYTHON_BIN 指定自定义 Python 解释器，一键安装不会修改外部环境；请在该环境中安装缺失依赖，或取消 EDUPI_PYTHON_BIN 后改用内置沙箱 ~/.edupi/science-venv。",
        external_send: false,
      };
    }

    // 1. If the managed science venv already exists, validate both Python >= 3.10 and pip
    // availability directly so dependency repair succeeds even when the host base interpreter
    // is older or unavailable, while recovering from interrupted venv creation lacking pip.
    let reuseExistingVenv = false;
    if (fs.existsSync(venvPython)) {
      try {
        const venvCheck = await run(venvPython, ["-c", VENV_READY_CHECK_SCRIPT], { timeout: 15_000, env });
        const statusLine = venvCheck.stdout.trim();
        if (/^\d+\.\d+:pip$/.test(statusLine)) {
          reuseExistingVenv = true;
        } else if (/^\d+\.\d+:no-pip$/.test(statusLine)) {
          await run(venvPython, ["-m", "ensurepip", "--upgrade"], { timeout: 120_000, env });
          const recheck = await run(venvPython, ["-c", VENV_READY_CHECK_SCRIPT], { timeout: 15_000, env });
          reuseExistingVenv = /^\d+\.\d+:pip$/.test(recheck.stdout.trim());
        }
      } catch {
        reuseExistingVenv = false;
      }
    }

    // 2. Only require a Python 3.10+ base interpreter when creating (or recreating) the venv.
    if (!reuseExistingVenv) {
      const candidates = options?.basePythonBin ? [options.basePythonBin] : resolveBasePythonCandidates();
      let selectedBase: string | null = null;
      let lastErr: unknown = null;
      for (const candidate of candidates) {
        try {
          const verCheck = await run(candidate, ["-c", PYTHON_310_CHECK_SCRIPT], { timeout: 15_000, env });
          if (/^\d+\.\d+/.test(verCheck.stdout.trim())) {
            selectedBase = candidate;
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }
      if (!selectedBase) {
        throw new Error(`未检测到 Python 3.10+ 运行环境，请先安装 Python 3（${lastErr instanceof Error ? lastErr.message : "unknown"}）`);
      }
      fs.mkdirSync(path.dirname(venvDir), { recursive: true });
      const venvArgs = fs.existsSync(venvDir) ? ["-m", "venv", "--clear", venvDir] : ["-m", "venv", venvDir];
      await run(selectedBase, venvArgs, { timeout: 120_000, env });
    }

    // 3. Install strictly whitelisted packages only (no caller-controlled args)
    await run(
      venvPython,
      [
        "-m",
        "pip",
        "install",
        "--upgrade",
        "--no-input",
        "--disable-pip-version-check",
        ...DESKTOP_SCIENCE_SANDBOX_WHITELIST_PACKAGES,
      ],
      { timeout: 300_000, env },
    );

    // 4. Force-refresh probe against the exact interpreter that received the installation
    cachedSandboxStatus = null;
    const refreshed = options?.probeFn
      ? options.probeFn(true)
      : probePythonCandidate({ bin: venvPython, label: venvLabel });
    if (!options?.venvDir) {
      cachedSandboxStatus = {
        value: refreshed,
        expiresAt: Date.now() + (refreshed.full_office_ready ? 60_000 : 5_000),
      };
    }
    if (!refreshed.full_office_ready) {
      return {
        ok: false,
        venv_dir_label: venvLabel,
        installed_packages: [...DESKTOP_SCIENCE_SANDBOX_WHITELIST_PACKAGES],
        sandbox: refreshed,
        error: `依赖安装后仍有缺失：${refreshed.missing_packages.join("、") || "未知组件"}`,
        external_send: false,
      };
    }

    return {
      ok: true,
      venv_dir_label: venvLabel,
      installed_packages: [...DESKTOP_SCIENCE_SANDBOX_WHITELIST_PACKAGES],
      sandbox: refreshed,
      external_send: false,
    };
  } catch (error) {
    return {
      ok: false,
      venv_dir_label: venvLabel,
      installed_packages: [...DESKTOP_SCIENCE_SANDBOX_WHITELIST_PACKAGES],
      error: error instanceof Error ? error.message : "安装本地科学算法沙箱失败",
      external_send: false,
    };
  } finally {
    sandboxGlobal.__edupiScienceSandboxInstalling = false;
  }
}

/**
 * Atomically reserves events and daily quota under an exclusive lock BEFORE any asynchronous
 * dispatch, then routes each reserved item into real Core content generation (`prepare_task`
 * or `agent-computer`). Never marks queued/running work or placeholder outlines as finished
 * deliveries; failed dispatches automatically roll back their reservation and refund quota.
 */
export async function runDesktopAnticipatoryExecution(params: {
  events: DesktopAnticipatoryEvent[];
  workspaceSummary?: DesktopWorkspaceContextSummary;
  eventKey?: string;
  nowIso?: string;
  prefsFilePath?: string;
  ledgerFilePath?: string;
  dataRoot?: string | null;
  authorizedScope?: DesktopAnticipatoryTeachingScope | null;
  startCoreTaskPrep?: (taskId: string) => Promise<{ state: string; error?: string | null }>;
  enqueueAgentComputerJob?: (input: {
    idempotencyKey: string;
    title: string;
    jobType: "document" | "ppt";
    instructions: string;
    sourceRefs: string[];
    outputKinds: string[];
  }) => Promise<{ job_id: string; status: string } | null>;
  lookupVerifiedTaskArtifact?: (taskId: string) => Promise<CoreGeneratedArtifactSummary | null>;
}): Promise<{
  ok: boolean;
  today: string;
  dispatched: DesktopAnticipatoryPendingDispatch[];
  completed: DesktopAnticipatoryDeliveryReceipt[];
  skipped_reason: string | null;
  plan: ReturnType<typeof planDesktopAnticipatoryDeliveries>;
  ledger: DesktopAnticipatoryLedger;
}> {
  const today = beijingTodayIso(params.nowIso);
  const ledgerPath = resolveDesktopCoreV2LedgerPath(params.ledgerFilePath, params.dataRoot);
  const prefsPath = resolveDesktopCoreV2PrefsPath(params.prefsFilePath, params.dataRoot);
  const scopedEvents = params.authorizedScope
    ? params.events.filter((event) => matchesDesktopAnticipatoryScope(event, params.authorizedScope!))
    : params.events;

  const batchId = crypto.randomUUID();
  liveDispatchBatches.add(batchId);
  try {
    // Phase 1: Atomically inspect prefs/ledger, reserve events & daily budget under exclusive lock.
    const reservation = await withAnticipatoryExecutionLock(ledgerPath, () => {
      const prefs = readDesktopAnticipatoryPrefs(prefsPath, params.dataRoot);
      const ledger = readDesktopAnticipatoryLedger(ledgerPath, params.dataRoot);
      const todayUsage = ledger.daily_usage[today] || { runs: 0, tokens: 0 };
      const deliveredKeys = ledger.deliveries.map((d) => d.event_key);
      const pendingKeys = ledger.pending_dispatches.map((d) => d.event_key);

      const plan = planDesktopAnticipatoryDeliveries({
        nowIso: today,
        events: scopedEvents,
        prefs,
        runsToday: todayUsage.runs,
        tokensToday: todayUsage.tokens,
        alreadyDeliveredEventKeys: deliveredKeys,
        pendingEventKeys: pendingKeys,
      });

      if (!prefs.enabled) {
        return { reserved: [] as Array<{ item: DesktopAnticipatoryScheduledItem; pending: DesktopAnticipatoryPendingDispatch }>, skipped_reason: "anticipatory_disabled", plan, ledger };
      }

      const targets = params.eventKey
        ? plan.scheduled.filter((item) => item.event_key === params.eventKey)
        : plan.scheduled;

      if (targets.length === 0) {
        const reason = params.eventKey
          ? (deliveredKeys.includes(params.eventKey)
            ? "already_ready_for_review"
            : pendingKeys.includes(params.eventKey)
              ? "preparation_in_progress"
              : plan.budget_deferred.some((d) => d.event_key === params.eventKey)
                ? "daily_budget_exhausted"
                : "event_not_scheduled")
          : plan.budget_deferred.length > 0
            ? "daily_budget_exhausted"
            : pendingKeys.length > 0
              ? "preparation_in_progress"
              : "no_due_events";
        return { reserved: [], skipped_reason: reason, plan, ledger };
      }

      const nowIso = new Date().toISOString();
      let dailyUsage = { ...ledger.daily_usage };
      const pendingDispatches = [...ledger.pending_dispatches];
      const reserved: Array<{ item: DesktopAnticipatoryScheduledItem; pending: DesktopAnticipatoryPendingDispatch }> = [];

      for (const item of targets) {
        const pending: DesktopAnticipatoryPendingDispatch = {
          event_key: item.event_key,
          scenario_id: item.scenario_id,
          scenario_title: item.scenario_title,
          title: item.title,
          due_date: item.due_date,
          day_key: today,
          estimated_tokens: item.estimated_tokens,
          execution_mode: item.executable_by_core_prep && item.task_id ? "core_prepare_task" : "agent_computer_job",
          status: "dispatching",
          task_id: item.task_id || null,
          source_event_id: item.source_event_id || null,
          job_id: null,
          batch_id: batchId,
          owner_pid: process.pid,
          dispatched_at: nowIso,
          requires_teacher_review: true,
          external_send: false,
        };
        pendingDispatches.push(pending);
        dailyUsage = adjustDayUsage(dailyUsage, today, 1, item.estimated_tokens);
        reserved.push({ item, pending });
      }

      const saved = saveDesktopAnticipatoryLedger({
        version: 2,
        daily_usage: dailyUsage,
        pending_dispatches: pendingDispatches,
        deliveries: ledger.deliveries,
      }, ledgerPath, params.dataRoot);

      return { reserved, skipped_reason: null as string | null, plan, ledger: saved };
    });

    if (reservation.reserved.length === 0) {
      return {
        ok: true,
        today,
        dispatched: [],
        completed: [],
        skipped_reason: reservation.skipped_reason,
        plan: reservation.plan,
        ledger: reservation.ledger,
      };
    }

    // Phase 2: Dispatch each atomically reserved item to real Core execution outside the lock.
    const dispatched: DesktopAnticipatoryPendingDispatch[] = [];
    const completed: DesktopAnticipatoryDeliveryReceipt[] = [];
    let dispatchErrors = 0;
    let pausedMidBatch = false;
    let fatalScopeError: unknown = null;

    for (const { item, pending } of reservation.reserved) {
      // Atomically verify pause switches AND live batch ownership before dispatching each item,
      // and renew the lease timestamp on remaining reservations owned by this batch.
      const preDispatch = await withAnticipatoryExecutionLock(ledgerPath, () => {
        const current = readDesktopAnticipatoryLedger(ledgerPath, params.dataRoot);
        const ownedEntry = current.pending_dispatches.find(
          (d) => d.event_key === item.event_key && d.status === "dispatching" && d.batch_id === batchId,
        );
        const latestPrefs = readDesktopAnticipatoryPrefs(prefsPath, params.dataRoot);
        if (!latestPrefs.enabled || latestPrefs.scenario_switches[item.scenario_id] === false) {
          if (ownedEntry) {
            saveDesktopAnticipatoryLedger({
              version: 2,
              daily_usage: adjustDayUsage(current.daily_usage, ownedEntry.day_key, -1, -ownedEntry.estimated_tokens),
              pending_dispatches: current.pending_dispatches.filter(
                (d) => !(d.event_key === item.event_key && d.batch_id === batchId),
              ),
              deliveries: current.deliveries,
            }, ledgerPath, params.dataRoot);
          }
          return "paused" as const;
        }
        if (!ownedEntry) {
          return "lost_ownership" as const;
        }
        const renewedAt = new Date().toISOString();
        const renewedPending = current.pending_dispatches.map((d) =>
          d.status === "dispatching" && d.batch_id === batchId
            ? { ...d, dispatched_at: renewedAt }
            : d,
        );
        saveDesktopAnticipatoryLedger({
          version: 2,
          daily_usage: current.daily_usage,
          pending_dispatches: renewedPending,
          deliveries: current.deliveries,
        }, ledgerPath, params.dataRoot);
        return "owned" as const;
      });
      if (preDispatch === "paused") {
        pausedMidBatch = true;
        continue;
      }
      if (preDispatch === "lost_ownership") {
        continue;
      }

      let settledPending: DesktopAnticipatoryPendingDispatch | null = null;
      let settledDelivery: DesktopAnticipatoryDeliveryReceipt | null = null;

      // Executable native Core preparation tasks MUST stay on the native Core preparation path:
      // if Core rejects or holds them (e.g. activation_pending, excerpt_unconfirmed, held), do NOT
      // bypass that decision by falling back to an independent agent-computer job.
      if (item.executable_by_core_prep && item.task_id) {
        if (params.startCoreTaskPrep) {
          try {
            const prep = await params.startCoreTaskPrep(item.task_id);
            if (prep.state === "ready" && params.lookupVerifiedTaskArtifact) {
              const verified = await params.lookupVerifiedTaskArtifact(item.task_id);
              if (verified && verified.available !== false && verified.size_bytes > 0) {
                const ext = path.extname(verified.relative_path).replace(/^\./, "").toLowerCase() || "docx";
                settledDelivery = {
                  event_key: item.event_key,
                  scenario_id: item.scenario_id,
                  scenario_title: item.scenario_title,
                  title: item.title,
                  due_date: item.due_date,
                  execution_mode: "core_prepare_task",
                  artifact_id: verified.artifact_id,
                  relative_path: verified.relative_path,
                  format: ext,
                  size_bytes: verified.size_bytes,
                  verified_readback: true,
                  task_id: item.task_id,
                  source_event_id: item.source_event_id || null,
                  job_id: null,
                  generated_at: new Date().toISOString(),
                  requires_teacher_review: true,
                  external_send: false,
                };
              } else {
                settledPending = {
                  ...pending,
                  execution_mode: "core_prepare_task",
                  status: "running",
                  task_id: item.task_id,
                  batch_id: null,
                  owner_pid: null,
                  dispatched_at: new Date().toISOString(),
                };
              }
            } else if (prep.state === "running") {
              settledPending = {
                ...pending,
                execution_mode: "core_prepare_task",
                status: "running",
                task_id: item.task_id,
                batch_id: null,
                owner_pid: null,
                dispatched_at: new Date().toISOString(),
              };
            }
          } catch (error) {
            if (error instanceof Error && error.name === "EduPiCloudError") fatalScopeError = error;
          }
        }
      } else if (params.enqueueAgentComputerJob) {
        // Calendar events or non-G1 tasks without a native Core preparation path route through
        // real Core agent-computer content generation.
        try {
          const sourceRefs = [
            ...(item.task_id && SAFE_REF_PATTERN.test(item.task_id) ? [item.task_id] : []),
            ...(item.source_event_id && SAFE_REF_PATTERN.test(item.source_event_id) ? [item.source_event_id] : []),
            ...(item.material_id && SAFE_REF_PATTERN.test(item.material_id) ? [item.material_id] : []),
            ...(params.workspaceSummary?.material_ids || []),
          ].filter((ref, idx, arr) => SAFE_REF_PATTERN.test(ref) && arr.indexOf(ref) === idx).slice(0, 8);
          const jobType: "document" | "ppt" = item.output_format === "pptx" ? "ppt" : "document";
          const job = await params.enqueueAgentComputerJob({
            idempotencyKey: `core-v2-anticipatory:${item.event_key}`.slice(0, 160),
            title: `${item.title}（提前备好）`.slice(0, 160),
            jobType,
            instructions: buildAnticipatoryAgentInstructions(item, params.workspaceSummary),
            sourceRefs,
            outputKinds: [jobType === "ppt" ? "pptx" : "docx"],
          });
          if (job?.job_id) {
            settledPending = {
              ...pending,
              execution_mode: "agent_computer_job",
              status: job.status === "running" ? "running" : "queued",
              job_id: job.job_id,
              batch_id: null,
              owner_pid: null,
              dispatched_at: new Date().toISOString(),
            };
          }
        } catch (error) {
          if (error instanceof Error && error.name === "EduPiCloudError") fatalScopeError = error;
        }
      }

      // Phase 3: Commit final dispatch status OR roll back reservation + refund budget atomically.
      await withAnticipatoryExecutionLock(ledgerPath, () => {
        const current = readDesktopAnticipatoryLedger(ledgerPath, params.dataRoot);
        const ownedEntry = current.pending_dispatches.find(
          (d) => d.event_key === item.event_key && d.status === "dispatching" && d.batch_id === batchId,
        );
        if (settledDelivery) {
          const nextUsage = ownedEntry
            ? current.daily_usage
            : adjustDayUsage(current.daily_usage, today, 1, item.estimated_tokens);
          const nextDeliveries = [
            ...current.deliveries.filter((d) => d.event_key !== settledDelivery!.event_key),
            settledDelivery,
          ];
          saveDesktopAnticipatoryLedger({
            version: 2,
            daily_usage: nextUsage,
            pending_dispatches: current.pending_dispatches.filter((d) => d.event_key !== item.event_key),
            deliveries: nextDeliveries,
          }, ledgerPath, params.dataRoot);
          completed.push(settledDelivery);
        } else if (settledPending) {
          const nextUsage = ownedEntry
            ? current.daily_usage
            : adjustDayUsage(current.daily_usage, today, 1, item.estimated_tokens);
          const nextPending = ownedEntry
            ? current.pending_dispatches.map((d) =>
              d.event_key === item.event_key && d.batch_id === batchId ? settledPending! : d,
            )
            : [
              ...current.pending_dispatches.filter((d) => d.event_key !== item.event_key),
              settledPending,
            ];
          saveDesktopAnticipatoryLedger({
            version: 2,
            daily_usage: nextUsage,
            pending_dispatches: nextPending,
            deliveries: current.deliveries,
          }, ledgerPath, params.dataRoot);
          dispatched.push(settledPending);
        } else {
          dispatchErrors += 1;
          if (ownedEntry) {
            saveDesktopAnticipatoryLedger({
              version: 2,
              daily_usage: adjustDayUsage(current.daily_usage, ownedEntry.day_key, -1, -ownedEntry.estimated_tokens),
              pending_dispatches: current.pending_dispatches.filter(
                (d) => !(d.event_key === item.event_key && d.batch_id === batchId),
              ),
              deliveries: current.deliveries,
            }, ledgerPath, params.dataRoot);
          }
        }
      });

      if (fatalScopeError) {
        // Roll back any remaining un-dispatched reservations owned by this batch before propagating scope change error.
        const remainingKeys = new Set(
          reservation.reserved
            .filter((entry) => entry.item.event_key !== item.event_key
              && !dispatched.some((d) => d.event_key === entry.item.event_key)
              && !completed.some((c) => c.event_key === entry.item.event_key))
            .map((entry) => entry.item.event_key),
        );
        if (remainingKeys.size > 0) {
          await withAnticipatoryExecutionLock(ledgerPath, () => {
            const current = readDesktopAnticipatoryLedger(ledgerPath, params.dataRoot);
            let nextUsage = { ...current.daily_usage };
            const kept = current.pending_dispatches.filter((d) => {
              if (!remainingKeys.has(d.event_key) || d.batch_id !== batchId) return true;
              nextUsage = adjustDayUsage(nextUsage, d.day_key, -1, -d.estimated_tokens);
              return false;
            });
            saveDesktopAnticipatoryLedger({
              version: 2,
              daily_usage: nextUsage,
              pending_dispatches: kept,
              deliveries: current.deliveries,
            }, ledgerPath, params.dataRoot);
          });
        }
        throw fatalScopeError;
      }
    }

    const finalPrefs = readDesktopAnticipatoryPrefs(prefsPath, params.dataRoot);
    const finalLedger = readDesktopAnticipatoryLedger(ledgerPath, params.dataRoot);
    const finalUsage = finalLedger.daily_usage[today] || { runs: 0, tokens: 0 };
    const updatedPlan = planDesktopAnticipatoryDeliveries({
      nowIso: today,
      events: scopedEvents,
      prefs: finalPrefs,
      runsToday: finalUsage.runs,
      tokensToday: finalUsage.tokens,
      alreadyDeliveredEventKeys: finalLedger.deliveries.map((d) => d.event_key),
      pendingEventKeys: finalLedger.pending_dispatches.map((d) => d.event_key),
    });

    return {
      ok: dispatchErrors === 0 || dispatched.length > 0 || completed.length > 0,
      today,
      dispatched,
      completed,
      skipped_reason:
        dispatched.length === 0 && completed.length === 0
          ? (pausedMidBatch ? "anticipatory_disabled" : dispatchErrors > 0 ? "dispatch_failed" : null)
          : null,
      plan: updatedPlan,
      ledger: finalLedger,
    };
  } finally {
    liveDispatchBatches.delete(batchId);
  }
}

export function buildDesktopCoreV2Snapshot(options?: {
  prefsFilePath?: string;
  ledgerFilePath?: string;
  dataRoot?: string | null;
  codeRoot?: string | null;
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
  const prefs = readDesktopAnticipatoryPrefs(options?.prefsFilePath, options?.dataRoot);
  const ledger = readDesktopAnticipatoryLedger(options?.ledgerFilePath, options?.dataRoot);
  const todayUsage = ledger.daily_usage[today] || { runs: 0, tokens: 0 };
  const plan = planDesktopAnticipatoryDeliveries({
    nowIso: today,
    events: options?.events || [],
    prefs,
    runsToday: todayUsage.runs,
    tokensToday: todayUsage.tokens,
    alreadyDeliveredEventKeys: ledger.deliveries.map((d) => d.event_key),
    pendingEventKeys: ledger.pending_dispatches.map((d) => d.event_key),
  });
  const scienceSandbox = options?.skipPythonProbe
    ? null
    : probeDesktopScienceSandbox(Boolean(options?.forceProbeRefresh));
  const kernelRegistration = inspectEducationMicrokernel(options?.codeRoot);
  const microkernelActive = kernelRegistration.registered_in_sessions && kernelRegistration.extension_file_exists;

  return {
    ok: true,
    core_commit: manifest.core_runtime.core_commit,
    runtime_schema_hash: manifest.core_runtime.runtime_schema_hash,
    microkernel: {
      adr: "ADR-072",
      active: microkernelActive,
      registered_in_sessions: kernelRegistration.registered_in_sessions,
      extension_file_exists: kernelRegistration.extension_file_exists,
      extension: microkernelActive ? CORE_V2_MICROKERNEL_EXTENSION_RELATIVE_PATH : null,
      configured_extensions: microkernelActive ? kernelRegistration.configured_extensions : 0,
      context_hooks: microkernelActive ? 1 : 0,
      skill_protocol_mode: microkernelActive ? "full_untruncated_idf" : "unavailable",
      gvr_dual_speed: microkernelActive,
      tools: microkernelActive ? CORE_V2_MICROKERNEL_TOOLS : [],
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
      pending_dispatches: [...ledger.pending_dispatches].reverse().slice(0, 20),
      deliveries: [...ledger.deliveries].reverse().slice(0, 20),
    },
    external_send: false as const,
    fact_write: false as const,
  };
}
