/**
 * M96 (#9): Teacher-facing Agent Memory Governance & Direct-Execution Preferences.
 *
 * Pure, zero-dependency helpers shared between Cloud system-prompt injection,
 * REST governance endpoints, and unit tests.
 * Uses existing `edupi.memories` table with deterministic memory_id (zero DB migrations).
 */

export const AGENT_EXECUTION_PREFS_MEMORY_ID = "agent-execution-prefs-v1";

export type DefaultDocFormat = "latex_pdf" | "word_docx";

export interface AgentExecutionPrefs {
  default_doc_format: DefaultDocFormat;
  include_answer_key_by_default: boolean;
  auto_verify_math: boolean;
  direct_execute_without_asking: boolean;
  custom_execution_note: string;
  updated_at?: string | null;
}

export interface GovernedMemoryItem {
  memory_id: string;
  category: string;
  content: string;
  pinned: boolean;
  kind: string;
  updated_at: string;
  created_at: string;
}

const INTERNAL_MEMORY_KINDS = new Set([
  "l4_policy",
  "subconscious_signal",
  "deliverable_preference",
  "core_v2_anticipatory_prefs",
  "agent_execution_prefs",
  "proactive_agent_state",
  "notice_collection_checklist",
  "temp_schedule_overrides",
  "edupi_native_homeroom_ledger",
  "connector_sync_summary",
]);

const INTERNAL_MEMORY_IDS = new Set([
  AGENT_EXECUTION_PREFS_MEMORY_ID,
  "proactive-agent-state-v1",
  "l4-policy-v1",
  "core-v2-anticipatory-prefs-v1",
  "temp-schedule-overrides-v1",
  "edupi_native_homeroom_ledger_v1",
  "edupi_connector_sync_summary_v1",
]);

export const DEFAULT_AGENT_EXECUTION_PREFS: AgentExecutionPrefs = {
  default_doc_format: "latex_pdf",
  include_answer_key_by_default: true,
  auto_verify_math: true,
  direct_execute_without_asking: true,
  custom_execution_note: "",
  updated_at: null,
};

export const VALID_DB_MEMORY_CATEGORIES = new Set([
  "semester",
  "class",
  "teaching",
  "preferences",
  "school",
]);

export function normalizeMemoryCategoryForDb(raw: unknown): "semester" | "class" | "teaching" | "preferences" | "school" {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "preference" || s === "preferences") return "preferences";
  if (s === "class_rule" || s === "class") return "class";
  if (s === "semester") return "semester";
  if (s === "school") return "school";
  return "teaching";
}

export function normalizeAgentExecutionPrefs(raw: unknown): AgentExecutionPrefs {
  const src =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const fmtRaw = String(src.default_doc_format || "").trim().toLowerCase();
  const default_doc_format: DefaultDocFormat =
    fmtRaw === "word_docx" || fmtRaw === "docx" || fmtRaw === "word"
      ? "word_docx"
      : "latex_pdf";
  const noteRaw = typeof src.custom_execution_note === "string" ? src.custom_execution_note : "";
  const custom_execution_note = noteRaw.replace(/[\r\n]+/gu, " ").trim().slice(0, 160);
  return {
    default_doc_format,
    include_answer_key_by_default:
      typeof src.include_answer_key_by_default === "boolean"
        ? src.include_answer_key_by_default
        : DEFAULT_AGENT_EXECUTION_PREFS.include_answer_key_by_default,
    auto_verify_math:
      typeof src.auto_verify_math === "boolean"
        ? src.auto_verify_math
        : DEFAULT_AGENT_EXECUTION_PREFS.auto_verify_math,
    direct_execute_without_asking:
      typeof src.direct_execute_without_asking === "boolean"
        ? src.direct_execute_without_asking
        : DEFAULT_AGENT_EXECUTION_PREFS.direct_execute_without_asking,
    custom_execution_note,
    updated_at: typeof src.updated_at === "string" ? src.updated_at : null,
  };
}

export function isInternalSystemMemoryRow(row: {
  memory_id?: unknown;
  memory?: unknown;
}): boolean {
  const id = String(row.memory_id || "").trim();
  if (id && INTERNAL_MEMORY_IDS.has(id)) return true;
  const mem =
    row.memory && typeof row.memory === "object" && !Array.isArray(row.memory)
      ? (row.memory as Record<string, unknown>)
      : {};
  const kind = String(mem.kind || "").trim();
  if (kind && INTERNAL_MEMORY_KINDS.has(kind)) return true;
  return false;
}

export function isUserVisibleMemoryRow(row: {
  memory_id?: unknown;
  category?: unknown;
  content?: unknown;
  memory?: unknown;
  state?: unknown;
}): boolean {
  if (isInternalSystemMemoryRow(row)) return false;
  const state = String(row.state || "active").trim();
  if (state !== "active") return false;
  const content = String(row.content || "").trim();
  return content.length > 0;
}

export function toGovernedMemoryItem(row: Record<string, unknown>): GovernedMemoryItem {
  const mem =
    row.memory && typeof row.memory === "object" && !Array.isArray(row.memory)
      ? (row.memory as Record<string, unknown>)
      : {};
  return {
    memory_id: String(row.memory_id || ""),
    category: String(row.category || "teaching"),
    content: String(row.content || "").trim(),
    pinned: mem.pinned === true || mem.kind === "teacher_pinned",
    kind: String(mem.kind || "memory"),
    updated_at: String(row.updated_at || row.created_at || ""),
    created_at: String(row.created_at || row.updated_at || ""),
  };
}

export function extractAgentExecutionPrefsFromRows(
  rows: readonly Record<string, unknown>[],
): AgentExecutionPrefs {
  for (const row of rows) {
    const id = String(row.memory_id || "").trim();
    const mem =
      row.memory && typeof row.memory === "object" && !Array.isArray(row.memory)
        ? (row.memory as Record<string, unknown>)
        : {};
    if (id === AGENT_EXECUTION_PREFS_MEMORY_ID || mem.kind === "agent_execution_prefs") {
      return normalizeAgentExecutionPrefs({
        ...mem,
        updated_at: typeof row.updated_at === "string" ? row.updated_at : mem.updated_at,
      });
    }
  }
  return { ...DEFAULT_AGENT_EXECUTION_PREFS };
}

export function formatAgentExecutionPrefsPromptBlock(prefs: AgentExecutionPrefs): string {
  const p = normalizeAgentExecutionPrefs(prefs);
  const lines: string[] = [
    "## 老师设定的小派直出执行偏好（必须严格遵守）",
    p.default_doc_format === "word_docx"
      ? "- **默认交付文档格式：可编辑 Word（`.docx`）**。老师未特别指定格式时，调用 `edupi_produce_teaching_doc` 优先传 `output_format: \"word_docx\"` 输出可编辑 Word 版；若老师明确要印刷 PDF 再出 PDF。"
      : "- **默认交付文档格式：印刷版黑白 PDF（XeLaTeX）**。老师未特别指定格式时，优先走 `edupi_produce_teaching_doc`（`output_format: \"latex_pdf\"`）或 `edupi_compile_latex` 输出真 PDF。",
    p.include_answer_key_by_default
      ? "- **默认附带答案解析**：出练习卷、小练或作业时，默认在文末或教师版附带参考答案与核心步骤解析，无需再问老师要不要答案。"
      : "- **默认仅出学生题面**：出练习卷或作业时默认不附答案解析，仅当老师主动说明时再补教师答案版。",
    p.auto_verify_math
      ? "- **数学与理科默认自动验算**：凡涉及计算、方程、函数、几何数值或答案核对，输出前必须先调 `edupi_python_compute` 逐题验算，确保零计算失误。"
      : "- **验算按需触发**：常规简单口算无需多步脚本验算，复杂综合题或老师要求核对时再调验算工具。",
    p.direct_execute_without_asking
      ? "- **直出免反复反问（已开启）**：只要老师指令清楚或已有素材，直接按默认格式与对应教学 Skill 交付第一版真成品，严禁先停下来反问「要不要排版 / 用什么格式 / 请选 A/B/C」，成品交完后再在末尾补 1 句轻微调提示即可。"
      : "- **先确认关键选项**：若版式、难度或范围存在多种做法，先给 2 个简短选项请老师拍板后再生成成品。",
  ];
  if (p.custom_execution_note) {
    lines.push(`- **老师自定义硬规矩**：${p.custom_execution_note}`);
  }
  return lines.join("\n");
}

/**
 * M97 (P0-3): Resolves final `edupi_produce_teaching_doc` output_format by respecting:
 * 1) Explicit user turn override ("要Word/docx" or "要PDF/印刷版"),
 * 2) Teacher's saved M96 AgentExecutionPrefs default format (`word_docx` vs `latex_pdf`),
 * 3) Template default + PDF safety guard (so default-PDF teachers uploading a `.docx` don't accidentally downgrade to Word).
 */
export function resolveTeachingDocOutputFormat(params: {
  explicitToolArg?: string | null;
  templateDefaultFmt: DefaultDocFormat;
  latestUserText?: string | null;
  userExplicitlyAskedWord: boolean;
  executionPrefs?: AgentExecutionPrefs | null;
}): { format: DefaultDocFormat; reason: string } {
  const userText = String(params.latestUserText || "");
  const userExplicitlyAskedPdf =
    /(?:导出|输出|生成|转成|做成|排成|给我|要|出)[^。！？\n]{0,12}(?:pdf|印刷版|打印版|latex)/iu.test(userText) ||
    /\b(?:latex_pdf|pdf版)\b/iu.test(userText);
  const explicitArg: DefaultDocFormat | undefined =
    params.explicitToolArg === "latex_pdf" || params.explicitToolArg === "word_docx"
      ? params.explicitToolArg
      : undefined;

  if (params.userExplicitlyAskedWord) {
    return { format: "word_docx", reason: "user_explicit_word" };
  }
  if (userExplicitlyAskedPdf) {
    return { format: "latex_pdf", reason: "user_explicit_pdf" };
  }

  const prefs = params.executionPrefs ? normalizeAgentExecutionPrefs(params.executionPrefs) : null;
  const teacherSavedWordDefault = Boolean(prefs && prefs.default_doc_format === "word_docx");
  if (teacherSavedWordDefault) {
    return { format: explicitArg || "word_docx", reason: "teacher_saved_word_pref" };
  }

  let format: DefaultDocFormat = explicitArg || params.templateDefaultFmt;
  if (format === "word_docx" && params.templateDefaultFmt === "latex_pdf") {
    format = "latex_pdf";
    return { format, reason: "pdf_template_guard" };
  }
  return { format, reason: explicitArg ? "explicit_arg" : "template_default" };
}

/**
 * Appends teacher's saved answer-key, math-verify & custom execution rules into the 4-Agent doc pipeline prompt.
 */
export function appendExecutionPrefsToDocPrompt(
  rawPrompt: string,
  prefs?: AgentExecutionPrefs | null,
): string {
  const base = String(rawPrompt || "").trim();
  if (!prefs) return base;
  const p = normalizeAgentExecutionPrefs(prefs);
  const hints: string[] = [];
  if (p.include_answer_key_by_default) {
    hints.push("默认在文末附带参考答案与核心步骤解析（除非本轮明确要求不附答案）。");
  } else {
    hints.push("默认仅输出学生题面，不附参考答案（除非本轮明确要求带答案）。");
  }
  if (p.auto_verify_math) {
    hints.push("涉及数学/理科计算或答案核对时，必须通过 SymPy 逐题验算确保零失误。");
  }
  if (p.custom_execution_note) {
    hints.push(`老师补充直出规矩：${p.custom_execution_note}`);
  }
  if (hints.length === 0) return base;
  return `${base}\n\n【教师默认执行偏好】${hints.join(" ")}`.trim();
}
