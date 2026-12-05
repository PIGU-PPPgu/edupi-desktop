// EduPi M46: Categorized Proactive Delivery Policy + Deliverable Style Spec Memory
// Shared between l4-engine.ts, harness.ts, and index.ts with zero circular dependencies.

import type { AdminDb } from "./l4-perception.ts";

export type DeliverableCategory = "teaching" | "learning" | "admin" | "parent";

export type DeliverableTypeId =
  | "study_guide"
  | "lesson_plan"
  | "mini_quiz"
  | "ppt_deck"
  | "student_followup"
  | "lesson_review"
  | "admin_report"
  | "parent_message";

export type DeliverableDeliveryMode = "auto_deliver" | "ask_first" | "remind_only";
export type DeliverableOutputFormat = "pdf" | "markdown" | "docx" | "pptx";
export type CommunicationStyleMode = "ultra_brief" | "balanced" | "detailed";

export interface DeliverablePolicyItem {
  mode: DeliverableDeliveryMode;
  outputFormat: DeliverableOutputFormat;
}

export type DeliverablePolicyMap = Record<DeliverableTypeId, DeliverablePolicyItem>;

export interface DeliverableCatalogMeta {
  type: DeliverableTypeId;
  category: DeliverableCategory;
  categoryLabel: string;
  label: string;
  shortDesc: string;
  l4Domain: "g1_prep" | "g2_followup" | "g3_admin" | "g4_reflection" | "g5_parent";
  allowedFormats: DeliverableOutputFormat[];
  defaultMode: DeliverableDeliveryMode;
  defaultFormat: DeliverableOutputFormat;
  supportsStyleInterview: boolean;
  /** Parent communication can NEVER auto-send externally; auto_deliver only drafts internally. */
  draftOnlyGuard?: boolean;
}

export const DELIVERABLE_CATALOG: readonly DeliverableCatalogMeta[] = [
  {
    type: "study_guide",
    category: "teaching",
    categoryLabel: "教学备课类",
    label: "导学案 / 学案",
    shortDesc: "课前预习、课堂探究、分层训练与独立答案页",
    l4Domain: "g1_prep",
    allowedFormats: ["pdf", "docx", "markdown"],
    defaultMode: "auto_deliver",
    defaultFormat: "pdf",
    supportsStyleInterview: true,
  },
  {
    type: "lesson_plan",
    category: "teaching",
    categoryLabel: "教学备课类",
    label: "教案 / 教学设计",
    shortDesc: "重难点、40 分钟环节时长、提问追问与板书设计",
    l4Domain: "g1_prep",
    allowedFormats: ["pdf", "docx", "markdown"],
    defaultMode: "auto_deliver",
    defaultFormat: "pdf",
    supportsStyleInterview: true,
  },
  {
    type: "mini_quiz",
    category: "teaching",
    categoryLabel: "教学备课类",
    label: "随堂小练 / 出口条",
    shortDesc: "3–5 题分层小测、核对版参考答案与易错点标注",
    l4Domain: "g1_prep",
    allowedFormats: ["pdf", "docx", "markdown"],
    defaultMode: "auto_deliver",
    defaultFormat: "pdf",
    supportsStyleInterview: true,
  },
  {
    type: "ppt_deck",
    category: "teaching",
    categoryLabel: "教学备课类",
    label: "PPT 教学课件",
    shortDesc: "16:9 宽屏课件，按你的配色、版式密度与讲稿习惯出稿",
    l4Domain: "g1_prep",
    allowedFormats: ["pptx", "markdown"],
    defaultMode: "ask_first",
    defaultFormat: "pptx",
    supportsStyleInterview: true,
  },
  {
    type: "student_followup",
    category: "learning",
    categoryLabel: "学情与反思类",
    label: "学生跟进与错题单",
    shortDesc: "针对薄弱点自动整理观察复核要点与微练习单",
    l4Domain: "g2_followup",
    allowedFormats: ["pdf", "markdown", "docx"],
    defaultMode: "auto_deliver",
    defaultFormat: "markdown",
    supportsStyleInterview: true,
  },
  {
    type: "lesson_review",
    category: "learning",
    categoryLabel: "学情与反思类",
    label: "课后反思与改进",
    shortDesc: "结合课表与学情整理简明复盘和下节课验证题",
    l4Domain: "g4_reflection",
    allowedFormats: ["markdown"],
    defaultMode: "ask_first",
    defaultFormat: "markdown",
    supportsStyleInterview: true,
  },
  {
    type: "admin_report",
    category: "admin",
    categoryLabel: "班务与行政类",
    label: "总结 / 方案 / 汇报",
    shortDesc: "临近截止日提前做好 80% 可直接修改提交的文档",
    l4Domain: "g3_admin",
    allowedFormats: ["docx", "markdown"],
    defaultMode: "auto_deliver",
    defaultFormat: "docx",
    supportsStyleInterview: true,
  },
  {
    type: "parent_message",
    category: "parent",
    categoryLabel: "家校沟通类（绝不外发）",
    label: "家长沟通草稿",
    shortDesc: "最多提前写好微信草稿等你审核，绝不会自动发送给家长",
    l4Domain: "g5_parent",
    allowedFormats: ["markdown"],
    defaultMode: "ask_first",
    defaultFormat: "markdown",
    supportsStyleInterview: true,
    draftOnlyGuard: true,
  },
] as const;

export const DELIVERABLE_CATALOG_MAP: Record<DeliverableTypeId, DeliverableCatalogMeta> =
  Object.fromEntries(DELIVERABLE_CATALOG.map((item) => [item.type, item])) as Record<
    DeliverableTypeId,
    DeliverableCatalogMeta
  >;

export const ALL_DELIVERABLE_TYPES: readonly DeliverableTypeId[] = DELIVERABLE_CATALOG.map(
  (c) => c.type,
);

export function isDeliverableTypeId(value: unknown): value is DeliverableTypeId {
  return typeof value === "string" && value in DELIVERABLE_CATALOG_MAP;
}

export function defaultDeliverablePolicies(): DeliverablePolicyMap {
  const out = {} as DeliverablePolicyMap;
  for (const item of DELIVERABLE_CATALOG) {
    out[item.type] = {
      mode: item.defaultMode,
      outputFormat: item.defaultFormat,
    };
  }
  return out;
}

export function normalizeDeliverablePolicies(
  raw: unknown,
  legacyDomains?: Partial<Record<"g1_prep" | "g2_followup" | "g3_admin" | "g4_reflection" | "g5_parent", boolean>>,
): DeliverablePolicyMap {
  const base = defaultDeliverablePolicies();
  const obj = raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;

  for (const meta of DELIVERABLE_CATALOG) {
    const entry = obj && obj[meta.type] && typeof obj[meta.type] === "object"
      ? (obj[meta.type] as Record<string, unknown>)
      : null;

    let mode: DeliverableDeliveryMode = meta.defaultMode;
    let outputFormat: DeliverableOutputFormat = meta.defaultFormat;

    if (entry) {
      if (entry.mode === "auto_deliver" || entry.mode === "ask_first" || entry.mode === "remind_only") {
        mode = entry.mode;
      }
      if (
        (entry.outputFormat === "pdf" || entry.outputFormat === "markdown" || entry.outputFormat === "docx" || entry.outputFormat === "pptx") &&
        meta.allowedFormats.includes(entry.outputFormat)
      ) {
        outputFormat = entry.outputFormat;
      } else if (
        (entry.output_format === "pdf" || entry.output_format === "markdown" || entry.output_format === "docx" || entry.output_format === "pptx") &&
        meta.allowedFormats.includes(entry.output_format)
      ) {
        outputFormat = entry.output_format;
      }
    } else if (legacyDomains && legacyDomains[meta.l4Domain] === false) {
      // Backward compatibility: if user previously disabled the coarse domain, don't auto-deliver its items
      mode = "remind_only";
    }

    base[meta.type] = { mode, outputFormat };
  }
  return base;
}

export function normalizeCommunicationStyle(raw: unknown): CommunicationStyleMode {
  return raw === "balanced" || raw === "detailed" ? raw : "ultra_brief";
}

export interface DeliverableStyleSpec {
  deliverable_type: DeliverableTypeId;
  memory_id: string;
  label: string;
  configured: boolean;
  summary: string;
  output_format: DeliverableOutputFormat;
  style_theme: string | null;
  layout_rules: string[];
  sections: string[];
  custom_notes: string;
  sample_material_id: string | null;
  source: "chat_interview" | "policy_sheet" | "default";
  updated_at: string | null;
}

export function deliverableSpecMemoryId(type: DeliverableTypeId): string {
  return `deliverable-spec-${type}`;
}

export function buildSpecSummaryLine(spec: {
  deliverable_type: DeliverableTypeId;
  output_format?: DeliverableOutputFormat;
  style_theme?: string | null;
  layout_rules?: string[];
  sections?: string[];
  custom_notes?: string;
}): string {
  const meta = DELIVERABLE_CATALOG_MAP[spec.deliverable_type];
  const themeLabelMap: Record<string, string> = {
    warm_editorial: "暖奶油纸面风",
    academy_navy: "学院深蓝大字风",
    forest_chalk: "黑板森绿板书风",
  };
  const fmtLabel =
    spec.output_format === "pdf"
      ? "出印刷版 PDF（默认）"
      : spec.output_format === "pptx"
        ? "出 .pptx 课件"
        : spec.output_format === "docx"
          ? "出 A4 Word"
          : "出 Markdown";
  const parts: string[] = [];
  if (spec.style_theme) {
    parts.push(themeLabelMap[spec.style_theme] || spec.style_theme);
  }
  if (spec.sections && spec.sections.length > 0) {
    parts.push(`栏目：${spec.sections.slice(0, 6).join("→")}`);
  }
  if (spec.layout_rules && spec.layout_rules.length > 0) {
    parts.push(spec.layout_rules.slice(0, 4).join("、"));
  }
  parts.push(fmtLabel);
  if (spec.custom_notes && spec.custom_notes.trim()) {
    parts.push(`补充：${spec.custom_notes.trim().slice(0, 120)}`);
  }
  return `【${meta.label}规范】${parts.join("；")}`.slice(0, 320);
}

export async function listDeliverableStyleSpecs(
  adminDb: AdminDb,
  workspaceId: string,
): Promise<DeliverableStyleSpec[]> {
  const memIds = ALL_DELIVERABLE_TYPES.map(deliverableSpecMemoryId);
  const { data } = await adminDb
    .from("memories")
    .select("memory_id,content,memory,updated_at")
    .eq("workspace_id", workspaceId)
    .in("memory_id", memIds)
    .is("deleted_at", null);

  const rowMap = new Map<string, { content?: string; memory?: Record<string, unknown>; updated_at?: string }>();
  for (const row of Array.isArray(data) ? data : []) {
    rowMap.set(String(row.memory_id || ""), row as { content?: string; memory?: Record<string, unknown>; updated_at?: string });
  }

  return DELIVERABLE_CATALOG.map((meta) => {
    const memId = deliverableSpecMemoryId(meta.type);
    const row = rowMap.get(memId);
    const mem = (row?.memory && typeof row.memory === "object" ? row.memory : {}) as Record<string, unknown>;
    const configured = Boolean(row && (mem.configured === true || String(row.content || "").trim().length > 0));
    const fmt =
      (mem.output_format === "pdf" || mem.output_format === "markdown" || mem.output_format === "docx" || mem.output_format === "pptx") &&
      meta.allowedFormats.includes(mem.output_format)
        ? mem.output_format
        : meta.defaultFormat;
    const layoutRules = Array.isArray(mem.layout_rules)
      ? mem.layout_rules.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 10)
      : [];
    const sections = Array.isArray(mem.sections)
      ? mem.sections.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 10)
      : [];
    const customNotes = typeof mem.custom_notes === "string" ? mem.custom_notes.trim() : "";
    const styleTheme = typeof mem.style_theme === "string" && mem.style_theme.trim() ? mem.style_theme.trim() : null;
    const summary = configured
      ? String(row?.content || "").trim() ||
        buildSpecSummaryLine({
          deliverable_type: meta.type,
          output_format: fmt,
          style_theme: styleTheme,
          layout_rules: layoutRules,
          sections,
          custom_notes: customNotes,
        })
      : "";

    return {
      deliverable_type: meta.type,
      memory_id: memId,
      label: meta.label,
      configured,
      summary,
      output_format: fmt,
      style_theme: styleTheme,
      layout_rules: layoutRules,
      sections,
      custom_notes: customNotes,
      sample_material_id: typeof mem.sample_material_id === "string" ? mem.sample_material_id : null,
      source: mem.source === "chat_interview" || mem.source === "policy_sheet" ? mem.source : "default",
      updated_at: typeof row?.updated_at === "string" ? row.updated_at : null,
    };
  });
}

export async function saveDeliverableStyleSpec(params: {
  adminDb: AdminDb;
  workspaceId: string;
  deliverableType: DeliverableTypeId;
  outputFormat?: DeliverableOutputFormat;
  styleTheme?: string | null;
  layoutRules?: string[];
  sections?: string[];
  customNotes?: string;
  sampleMaterialId?: string | null;
  summaryOverride?: string | null;
  source?: "chat_interview" | "policy_sheet";
}): Promise<DeliverableStyleSpec> {
  const meta = DELIVERABLE_CATALOG_MAP[params.deliverableType];
  const memId = deliverableSpecMemoryId(params.deliverableType);
  const nowIso = new Date().toISOString();

  // Merge with any existing spec so partial voice/chat updates keep prior rules!
  const { data: prevRow } = await params.adminDb
    .from("memories")
    .select("content,memory,revision")
    .eq("workspace_id", params.workspaceId)
    .eq("memory_id", memId)
    .is("deleted_at", null)
    .maybeSingle();
  const prevMem = (prevRow?.memory && typeof prevRow.memory === "object"
    ? prevRow.memory
    : {}) as Record<string, unknown>;

  const outputFormat: DeliverableOutputFormat =
    params.outputFormat && meta.allowedFormats.includes(params.outputFormat)
      ? params.outputFormat
      : (prevMem.output_format === "pdf" || prevMem.output_format === "markdown" || prevMem.output_format === "docx" || prevMem.output_format === "pptx") &&
          meta.allowedFormats.includes(prevMem.output_format)
        ? prevMem.output_format
        : meta.defaultFormat;

  const styleTheme =
    params.styleTheme !== undefined
      ? (params.styleTheme && params.styleTheme.trim() ? params.styleTheme.trim().slice(0, 60) : null)
      : typeof prevMem.style_theme === "string"
        ? prevMem.style_theme
        : null;

  const layoutRules =
    params.layoutRules !== undefined
      ? params.layoutRules.map((s) => String(s || "").trim().slice(0, 60)).filter(Boolean).slice(0, 10)
      : Array.isArray(prevMem.layout_rules)
        ? prevMem.layout_rules.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 10)
        : [];

  const sections =
    params.sections !== undefined
      ? params.sections.map((s) => String(s || "").trim().slice(0, 40)).filter(Boolean).slice(0, 10)
      : Array.isArray(prevMem.sections)
        ? prevMem.sections.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 10)
        : [];

  const customNotes =
    params.customNotes !== undefined
      ? params.customNotes.trim().slice(0, 500)
      : typeof prevMem.custom_notes === "string"
        ? prevMem.custom_notes
        : "";

  const sampleMaterialId =
    params.sampleMaterialId !== undefined
      ? (params.sampleMaterialId && params.sampleMaterialId.trim() ? params.sampleMaterialId.trim().slice(0, 120) : null)
      : typeof prevMem.sample_material_id === "string"
        ? prevMem.sample_material_id
        : null;

  const summary =
    params.summaryOverride && params.summaryOverride.trim()
      ? params.summaryOverride.trim().slice(0, 320)
      : buildSpecSummaryLine({
          deliverable_type: params.deliverableType,
          output_format: outputFormat,
          style_theme: styleTheme,
          layout_rules: layoutRules,
          sections,
          custom_notes: customNotes,
        });

  const source = params.source || "policy_sheet";

  const nextRevision = Number((prevRow as { revision?: number } | null)?.revision || 0) + 1;
  await params.adminDb.from("memories").upsert(
    {
      workspace_id: params.workspaceId,
      memory_id: memId,
      category: "preferences",
      content: summary,
      state: "active",
      revision: nextRevision,
      memory: {
        kind: "deliverable_preference",
        deliverable_type: params.deliverableType,
        configured: true,
        output_format: outputFormat,
        style_theme: styleTheme,
        layout_rules: layoutRules,
        sections,
        custom_notes: customNotes,
        sample_material_id: sampleMaterialId,
        source,
        updated_at: nowIso,
      },
      external_send: false,
      deleted_at: null,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,memory_id" },
  );

  return {
    deliverable_type: params.deliverableType,
    memory_id: memId,
    label: meta.label,
    configured: true,
    summary,
    output_format: outputFormat,
    style_theme: styleTheme,
    layout_rules: layoutRules,
    sections,
    custom_notes: customNotes,
    sample_material_id: sampleMaterialId,
    source,
    updated_at: nowIso,
  };
}

export function formatDeliverableSpecsForPrompt(specs: DeliverableStyleSpec[]): string {
  const configured = specs.filter((s) => s.configured && s.summary);
  if (configured.length === 0) return "";
  return configured
    .map((s) => `- **${s.label}**（${s.output_format}）：${s.summary}`)
    .join("\n");
}
