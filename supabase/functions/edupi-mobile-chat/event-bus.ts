// M125 (P2): Unified Post-Ingest Event Bus & Headless Background Task Queue
// Separates silent background preparation/drafting from intrusive phone push notifications.
// Reuses existing RLS-verified `edupi.l5_signal_inbox`, `edupi.core_preparation_runs`, and `edupi.artifacts`
// with ZERO destructive or schema-altering migrations.

import {
  callDocStudio,
  normalizeDocumentTemplateSpec,
  resolveMatchingDocumentTemplate,
  type WorkspaceSkillRow,
} from "./harness.ts";
import { loadFusedStudentGraphFromDb } from "./student-graph-fusion.ts";
import { commitRecordingStickingPointsToGraph } from "./lesson-to-homework.ts";

// deno-lint-ignore no-explicit-any
type AdminDb = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface CloudLlmConfigLite {
  baseUrl: string;
  apiKey: string;
  modelId: string;
}

export type PostIngestEventKind =
  | "classroom_recording_reviewed"
  | "score_sheet_committed"
  | "homework_photo_graded"
  | "notice_collection_created"
  | "zhixue_synced"
  | "material_uploaded"
  | "student_event_recorded";

export interface PostIngestEvent {
  eventKind: PostIngestEventKind;
  refId: string;
  title: string;
  summary: string;
  className?: string | null;
  subject?: string | null;
  studentNames?: string[];
  dueDate?: string | null;
  dueTime?: string | null;
  anomalyCount?: number;
  meta?: Record<string, unknown>;
}

export interface L5SignalInsertPayload {
  signal_id: string;
  workspace_id: string;
  source_kind: "dingtalk" | "timetable" | "zhixue" | "desktop_folder" | "manual_clip";
  source_ref: string;
  title: string;
  summary: string;
  due_date: string | null;
  due_time: string | null;
  priority: number;
  action_kind: "submit_file" | "class_prep" | "exam_review" | "followup";
  deliverable_format: "latex_pdf" | "word_docx" | "xlsx" | "pptx";
  raw_context_json: Record<string, unknown>;
  updated_at: string;
}

export type HeadlessJobKind =
  | "warmup_pdf"
  | "layered_homework"
  | "variant_practice"
  | "lecture_plan"
  | "compose_paper"
  | "generate_doc";

export interface NormalizedHeadlessJobRequest {
  jobKind: HeadlessJobKind;
  capabilityId: string;
  title: string;
  prompt: string;
  contentMarkdown: string;
  answerKey: string;
  className: string;
  subject: string;
  studentName: string;
  requestedFormat: "latex_pdf" | "word_docx" | "auto";
  includeExamHeader: boolean;
  pageLayout: "a4_portrait" | "a3_two_col";
  runAsync: boolean;
}

export interface HeadlessJobDeliverable {
  artifact_id: string;
  title: string;
  file_name: string;
  format: "pdf" | "docx" | "md";
  mime_type: string;
  storage_path: string;
  signed_url: string;
  size_bytes: number;
  preview_excerpt: string;
  applied_template?: string | null;
  ready_for_one_tap_render?: boolean;
}

export interface HeadlessJobView {
  run_id: string;
  job_kind: string;
  capability_id: string;
  title: string;
  class_name: string;
  subject: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  error_message: string | null;
  deliverable: HeadlessJobDeliverable | null;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

const VALID_L5_SOURCE_KINDS = new Set([
  "dingtalk",
  "timetable",
  "zhixue",
  "desktop_folder",
  "manual_clip",
]);

function safeTrim(v: unknown, max = 240): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function beijingDateIso(nowMs = Date.now()): string {
  const shifted = new Date(nowMs + 8 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function stableShortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

// ============================================================================
// 1. Pure Event Mappers & Valid Artifact Builder (100% unit-testable)
// ============================================================================

export function mapPostIngestEventToL5Signal(
  workspaceId: string,
  event: PostIngestEvent,
  nowIso = new Date().toISOString(),
): L5SignalInsertPayload {
  const refClean = safeTrim(event.refId, 120) || stableShortHash(`${event.eventKind}:${event.title}`);
  let sourceKind: L5SignalInsertPayload["source_kind"] = "manual_clip";
  let actionKind: L5SignalInsertPayload["action_kind"] = "followup";
  let priority = 62;
  let deliverableFormat: L5SignalInsertPayload["deliverable_format"] = "latex_pdf";

  switch (event.eventKind) {
    case "classroom_recording_reviewed":
      sourceKind = "timetable";
      actionKind = "class_prep";
      priority = 72;
      break;
    case "score_sheet_committed":
      sourceKind = "manual_clip";
      actionKind = "exam_review";
      priority = (event.anomalyCount ?? 0) >= 3 ? 78 : 66;
      break;
    case "homework_photo_graded":
      sourceKind = "manual_clip";
      actionKind = "followup";
      priority = 64;
      break;
    case "notice_collection_created":
      sourceKind = "manual_clip";
      actionKind = "submit_file";
      priority = event.dueDate ? 84 : 74;
      deliverableFormat = "word_docx";
      break;
    case "zhixue_synced":
      sourceKind = "zhixue";
      actionKind = "exam_review";
      priority = 68;
      break;
    case "material_uploaded":
      sourceKind = "desktop_folder";
      actionKind = "class_prep";
      priority = 58;
      break;
    case "student_event_recorded":
      sourceKind = "manual_clip";
      actionKind = "followup";
      priority = 60;
      break;
  }

  if (!VALID_L5_SOURCE_KINDS.has(sourceKind)) {
    sourceKind = "manual_clip";
  }

  const sourceRef = `${event.eventKind}:${refClean}`.slice(0, 160);
  const signalId = `sig_bus_${stableShortHash(`${workspaceId}:${sourceKind}:${sourceRef}`)}`;

  return {
    signal_id: signalId,
    workspace_id: workspaceId,
    source_kind: sourceKind,
    source_ref: sourceRef,
    title: safeTrim(event.title, 160) || "教学数据已更新",
    summary: safeTrim(event.summary, 400),
    due_date: event.dueDate && /^\d{4}-\d{2}-\d{2}$/u.test(event.dueDate) ? event.dueDate : null,
    due_time: event.dueTime && /^\d{2}:\d{2}$/u.test(event.dueTime) ? event.dueTime : null,
    priority: Math.max(0, Math.min(100, Math.round(priority))),
    action_kind: actionKind,
    deliverable_format: deliverableFormat,
    raw_context_json: {
      event_kind: event.eventKind,
      class_name: event.className || null,
      subject: event.subject || null,
      student_names: (event.studentNames || []).slice(0, 12),
      anomaly_count: event.anomalyCount ?? 0,
      ...(event.meta || {}),
    },
    updated_at: nowIso,
  };
}

/**
 * Builds a schema-valid row for `edupi.artifacts` when a classroom recording review finishes.
 * Fixes the silent upsert failure caused by nonexistent columns (`artifact_kind`, `content_text`, `meta_json`).
 */
export function buildClassroomReviewArtifactRow(params: {
  workspaceId: string;
  recordingId: string;
  localSessionId?: string;
  lessonTitle: string;
  className?: string;
  subject?: string;
  durationSec?: number;
  narrativeSummary?: string;
  reviewMarkdown: string;
  nowIso?: string;
}): Record<string, unknown> {
  const cleanRecId = params.recordingId.replace(/[^A-Za-z0-9]/g, "").slice(0, 14) || "rec";
  const artifactId = `classroom-rec-${cleanRecId}`;
  const trimmedMd = params.reviewMarkdown.trim().slice(0, 24_000);
  const byteLen = new TextEncoder().encode(trimmedMd).byteLength;
  return {
    workspace_id: params.workspaceId,
    artifact_id: artifactId,
    title: `课堂实录总结：${safeTrim(params.lessonTitle, 100) || "课堂实录"}`,
    relative_path: `artifacts/${artifactId}.md`,
    origin: "preparation",
    access: "editable",
    size_bytes: byteLen,
    revision: 1,
    artifact: {
      kind: "classroom_recording_review",
      format: "markdown",
      content: trimmedMd,
      recording_id: params.recordingId,
      local_session_id: params.localSessionId || "",
      class_name: params.className || "",
      subject: params.subject || "",
      duration_sec: Math.max(0, Math.round(params.durationSec || 0)),
      narrative_summary: safeTrim(params.narrativeSummary, 500),
    },
    external_send: false,
    updated_at: params.nowIso || new Date().toISOString(),
  };
}

export function shouldCreateSilentBackgroundDraft(event: PostIngestEvent): boolean {
  if (event.eventKind === "classroom_recording_reviewed") return true;
  if (event.eventKind === "score_sheet_committed" && (event.anomalyCount ?? 0) >= 2) return true;
  if (event.eventKind === "notice_collection_created" && Boolean(event.dueDate)) return true;
  return false;
}

export function normalizeHeadlessJobRequest(raw: Record<string, unknown>): NormalizedHeadlessJobRequest {
  const rawKind = safeTrim(raw.job_kind || raw.kind, 40).toLowerCase();
  const allowedKinds: HeadlessJobKind[] = [
    "warmup_pdf",
    "layered_homework",
    "variant_practice",
    "lecture_plan",
    "compose_paper",
    "generate_doc",
  ];
  const jobKind: HeadlessJobKind = allowedKinds.includes(rawKind as HeadlessJobKind)
    ? (rawKind as HeadlessJobKind)
    : "generate_doc";
  const title = safeTrim(raw.title, 140) || "教学文档生成";
  const prompt = safeTrim(raw.prompt, 4000);
  const contentMarkdown = safeTrim(raw.content_markdown, 28_000);
  const answerKey = safeTrim(raw.answer_key, 12_000);
  const className = safeTrim(raw.class_name, 60);
  const subject = safeTrim(raw.subject, 40);
  const studentName = safeTrim(raw.student_name, 60);
  const rawFmt = safeTrim(raw.format || raw.output_format, 24).toLowerCase();
  const requestedFormat: "latex_pdf" | "word_docx" | "auto" =
    rawFmt === "word" || rawFmt === "docx" || rawFmt === "word_docx"
      ? "word_docx"
      : rawFmt === "pdf" || rawFmt === "latex" || rawFmt === "latex_pdf"
        ? "latex_pdf"
        : "auto";
  const includeExamHeader =
    raw.include_exam_header === true ||
    jobKind === "compose_paper" ||
    jobKind === "variant_practice" ||
    jobKind === "warmup_pdf" ||
    jobKind === "layered_homework";
  const pageLayout = raw.page_layout === "a3_two_col" ? "a3_two_col" : "a4_portrait";
  const runAsync = raw.sync !== true;

  return {
    jobKind,
    capabilityId: `headless:${jobKind}`,
    title,
    prompt,
    contentMarkdown,
    answerKey,
    className,
    subject,
    studentName,
    requestedFormat,
    includeExamHeader,
    pageLayout,
    runAsync,
  };
}

export function resolveHeadlessOutputFormat(
  requested: "latex_pdf" | "word_docx" | "auto",
  teacherPrefersWord: boolean,
): "latex_pdf" | "word_docx" {
  if (requested === "word_docx") return "word_docx";
  if (requested === "latex_pdf") return "latex_pdf";
  return teacherPrefersWord ? "word_docx" : "latex_pdf";
}

export function mapHeadlessRunToJobView(row: Record<string, unknown>): HeadlessJobView {
  const capId = String(row.capability_id || "headless:generate_doc");
  const deliverables = Array.isArray(row.deliverables_json)
    ? (row.deliverables_json as Array<Record<string, unknown>>)
    : [];
  const primary =
    deliverables.find((d) => d && typeof d === "object" && (d.storage_path || d.artifact_id)) ||
    deliverables.find(
      (d) =>
        d &&
        typeof d === "object" &&
        (d.ready_for_one_tap_render === true ||
          typeof d.preview_excerpt === "string" ||
          typeof d.title === "string"),
    ) ||
    null;
  const resolvedFmt: "pdf" | "docx" | "md" = primary
    ? primary.format === "docx"
      ? "docx"
      : primary.format === "md" || (!primary.storage_path && !primary.signed_url && primary.ready_for_one_tap_render === true)
        ? "md"
        : "pdf"
    : "pdf";
  const deliverable: HeadlessJobDeliverable | null = primary
    ? {
        artifact_id: String(primary.artifact_id || ""),
        title: String(primary.title || row.title || "教学文档"),
        file_name: String(
          primary.file_name ||
            (resolvedFmt === "md"
              ? `${String(primary.title || row.title || "draft").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 48)}.md`
              : resolvedFmt === "docx"
                ? "document.docx"
                : "document.pdf"),
        ),
        format: resolvedFmt,
        mime_type: String(
          primary.mime_type ||
            (resolvedFmt === "docx"
              ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              : resolvedFmt === "md"
                ? "text/markdown"
                : "application/pdf"),
        ),
        storage_path: String(primary.storage_path || ""),
        signed_url: String(primary.signed_url || primary.download_url || ""),
        size_bytes: Number(primary.size_bytes || 0) || 0,
        preview_excerpt: String(primary.preview_excerpt || "").slice(0, 600),
        applied_template: typeof primary.applied_template === "string" ? primary.applied_template : null,
        ready_for_one_tap_render:
          primary.ready_for_one_tap_render === true ||
          (!primary.storage_path && !primary.signed_url && resolvedFmt === "md"),
      }
    : null;

  const rawStatus = String(row.status || "queued");
  const status: HeadlessJobView["status"] =
    rawStatus === "running" || rawStatus === "completed" || rawStatus === "failed" || rawStatus === "cancelled"
      ? rawStatus
      : "queued";

  return {
    run_id: String(row.run_id || ""),
    job_kind: capId.replace(/^(?:headless|auto):/u, ""),
    capability_id: capId,
    title: String(row.title || "后台任务"),
    class_name: String(row.class_name || ""),
    subject: String(row.subject || ""),
    status,
    error_message: typeof row.error_message === "string" && row.error_message ? row.error_message : null,
    deliverable,
    started_at: typeof row.started_at === "string" ? row.started_at : null,
    completed_at: typeof row.completed_at === "string" ? row.completed_at : null,
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

// ============================================================================
// 2. Unified Post-Ingest Silent Dispatcher (NEVER sends phone push spam)
// ============================================================================

export async function dispatchPostIngestEvent(params: {
  adminDb: AdminDb;
  workspaceId: string;
  event: PostIngestEvent;
  recordingRowForAutoSync?: (Record<string, unknown> & { recording_id: string }) | null;
}): Promise<{
  ok: boolean;
  signal_id: string | null;
  graph_events_synced: number;
  silent_draft_run_id: string | null;
}> {
  const { adminDb, workspaceId, event } = params;
  const nowIso = new Date().toISOString();
  const payload = mapPostIngestEventToL5Signal(workspaceId, event, nowIso);
  let signalId: string | null = null;
  let graphEventsSynced = 0;
  let silentDraftRunId: string | null = null;

  // Step 1: Upsert into `l5_signal_inbox` idempotently (skip already dismissed/done items)
  try {
    const { data: existing } = await adminDb
      .from("l5_signal_inbox")
      .select("signal_id,status")
      .eq("workspace_id", workspaceId)
      .eq("source_kind", payload.source_kind)
      .eq("source_ref", payload.source_ref)
      .maybeSingle();

    const alreadyHandled = existing && (existing.status === "done" || existing.status === "dismissed");
    if (!alreadyHandled) {
      const { data: upserted } = await adminDb
        .from("l5_signal_inbox")
        .upsert(payload, { onConflict: "workspace_id,source_kind,source_ref" })
        .select("signal_id")
        .maybeSingle();
      signalId = String(upserted?.signal_id || payload.signal_id);
    } else {
      signalId = String(existing.signal_id || payload.signal_id);
    }
  } catch (err) {
    console.warn("[event-bus] l5_signal_inbox upsert skipped:", err);
  }

  // Step 2: When a classroom recording finishes, automatically sync sticking points into fused student graph
  if (event.eventKind === "classroom_recording_reviewed" && params.recordingRowForAutoSync) {
    try {
      const fused = await loadFusedStudentGraphFromDb({
        adminDb,
        workspaceId,
        classFilter: (event.className as string | null) || "ALL",
      });
      const committed = await commitRecordingStickingPointsToGraph({
        adminDb,
        workspaceId,
        recording: params.recordingRowForAutoSync,
        fusedGraph: fused,
        observedOn: beijingDateIso(),
      });
      graphEventsSynced = Number(committed?.inserted_events || 0);
    } catch (err) {
      console.warn("[event-bus] auto recording graph sync skipped:", err);
    }
  }

  // Step 3: Silently stage a ready preparation draft in `core_preparation_runs` (zero push spam)
  if (shouldCreateSilentBackgroundDraft(event)) {
    try {
      const runId = `auto-${event.eventKind.slice(0, 8)}-${stableShortHash(`${workspaceId}:${event.refId}`)}`;
      const draftTitle =
        event.eventKind === "classroom_recording_reviewed"
          ? `课后分层作业草稿：${safeTrim(event.title, 70)}`
          : event.eventKind === "score_sheet_committed"
            ? `成绩讲评提纲草稿：${safeTrim(event.title, 70)}`
            : `材料收齐提醒草稿：${safeTrim(event.title, 70)}`;

      const { error: runErr } = await adminDb.from("core_preparation_runs").upsert(
        {
          run_id: runId,
          workspace_id: workspaceId,
          title: draftTitle,
          class_name: safeTrim(event.className, 60),
          subject: safeTrim(event.subject, 40),
          target_date: event.dueDate && /^\d{4}-\d{2}-\d{2}$/u.test(event.dueDate) ? event.dueDate : beijingDateIso(),
          capability_id: `auto:${event.eventKind}`,
          status: "completed",
          attempt: 1,
          input_json: {
            source_event: event.eventKind,
            ref_id: event.refId,
            summary: safeTrim(event.summary, 300),
            silent_auto_draft: true,
          },
          deliverables_json: [
            {
              title: draftTitle,
              format: "md",
              preview_excerpt: safeTrim(event.summary, 240),
              ready_for_one_tap_render: true,
            },
          ],
          evidence_gaps: [],
          external_send: false,
          started_at: nowIso,
          completed_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,run_id" },
      );
      if (!runErr) {
        silentDraftRunId = runId;
      }
    } catch (err) {
      console.warn("[event-bus] silent draft staging skipped:", err);
    }
  }

  return {
    ok: true,
    signal_id: signalId,
    graph_events_synced: graphEventsSynced,
    silent_draft_run_id: silentDraftRunId,
  };
}

// ============================================================================
// 3. Headless Background Document & Prep Job Runner (No /chat Redirect Needed)
// ============================================================================

async function generateHeadlessMarkdownWithLlm(params: {
  cloudCfg: CloudLlmConfigLite | null;
  req: NormalizedHeadlessJobRequest;
}): Promise<{ markdown: string; answerKey: string }> {
  const { cloudCfg, req } = params;
  if (req.contentMarkdown) {
    return { markdown: req.contentMarkdown, answerKey: req.answerKey };
  }
  if (!cloudCfg?.apiKey || !cloudCfg?.baseUrl || !cloudCfg?.modelId) {
    // Graceful deterministic fallback markdown if no LLM key is configured
    return {
      markdown: `# ${req.title}\n\n${req.className ? `**班级**：${req.className}  ` : ""}${req.subject ? `**学科**：${req.subject}` : ""}\n\n## 任务说明\n\n${req.prompt || "已根据当前教学记录生成初稿，请补充或微调具体题目。"}`,
      answerKey: req.answerKey,
    };
  }

  const sysPrompt =
    "你是严谨的中小学一线教研员与排版专家。请直接输出结构清晰、可直接印刷给学生或教师使用的 Markdown 正文（数学公式用 $...$ 与 $$...$$），不要输出开场白、寒暄或“好的我来帮您”，也不要向老师反问确认。若包含参考答案，请在最后单独使用 `## 参考答案与解析` 小节输出。严禁在全班卷面上泄漏任何学生个人姓名。";
  const userPrompt = [
    `文档标题：${req.title}`,
    req.className ? `适用班级：${req.className}` : "",
    req.subject ? `学科：${req.subject}` : "",
    req.studentName && req.jobKind === "variant_practice" ? `针对学生：${req.studentName}（个人专属巩固单）` : "",
    `具体要求：\n${req.prompt || "生成一份精炼实用的教学材料。"}`,
  ]
    .filter(Boolean)
    .join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 42_000);
  try {
    const resp = await fetch(`${cloudCfg.baseUrl.replace(/\/+$/u, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cloudCfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cloudCfg.modelId,
        temperature: 0.25,
        max_tokens: 3200,
        messages: [
          { role: "system", content: sysPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`LLM HTTP ${resp.status}`);
    }
    const jsonResp = await resp.json();
    const rawContent = String(jsonResp?.choices?.[0]?.message?.content || "").trim();
    if (!rawContent) {
      throw new Error("模型返回内容为空");
    }
    // Split optional answer key section cleanly when present
    const splitMatch = rawContent.split(/\n#{1,3}\s*(?:参考答案与解析|参考答案|答案与解析)\s*\n/u);
    if (splitMatch.length >= 2) {
      return {
        markdown: splitMatch[0].trim(),
        answerKey: splitMatch.slice(1).join("\n\n").trim(),
      };
    }
    return { markdown: rawContent, answerKey: req.answerKey };
  } finally {
    clearTimeout(timer);
  }
}

async function detectTeacherWordPreference(adminDb: AdminDb, workspaceId: string): Promise<boolean> {
  try {
    const { data } = await adminDb
      .from("memories")
      .select("memory_id,content,memory")
      .eq("workspace_id", workspaceId)
      .eq("state", "active")
      .is("deleted_at", null)
      .in("memory_id", ["edupi_agent_execution_prefs_v1"])
      .maybeSingle();
    const prefObj = data?.memory && typeof data.memory === "object"
      ? (data.memory as Record<string, unknown>)
      : null;
    if (prefObj && String(prefObj.default_doc_format || "").toLowerCase().includes("word")) {
      return true;
    }
    const txt = String(data?.content || "");
    if (/默认.*(?:Word|docx)|优先.*(?:Word|docx)/iu.test(txt)) return true;
  } catch {
    // non-fatal
  }
  return false;
}

export async function executeHeadlessJobRun(params: {
  adminDb: AdminDb;
  workspaceId: string;
  runId: string;
  req: NormalizedHeadlessJobRequest;
  cloudCfg: CloudLlmConfigLite | null;
}): Promise<HeadlessJobDeliverable> {
  const { adminDb, workspaceId, runId, req, cloudCfg } = params;
  const startedIso = new Date().toISOString();

  await adminDb
    .from("core_preparation_runs")
    .update({ status: "running", started_at: startedIso, updated_at: startedIso })
    .eq("workspace_id", workspaceId)
    .eq("run_id", runId);

  try {
    const teacherPrefersWord = await detectTeacherWordPreference(adminDb, workspaceId);
    const resolvedFmt = resolveHeadlessOutputFormat(req.requestedFormat, teacherPrefersWord);

    const { markdown, answerKey } = await generateHeadlessMarkdownWithLlm({ cloudCfg, req });

    // Load active document templates matching this material
    let appliedTemplateName: string | null = null;
    let templateSpec: Record<string, unknown> | undefined;
    try {
      const { data: tplRows } = await adminDb
        .from("workspace_skills")
        .select("skill_id,name,description,content,source,enabled,skill_kind,template_category,is_default_template,template_spec_json,source_storage_path,updated_at")
        .eq("workspace_id", workspaceId)
        .eq("skill_kind", "document_template")
        .eq("enabled", true)
        .order("is_default_template", { ascending: false })
        .order("updated_at", { ascending: false })
        .limit(20);
      const activeTemplates = Array.isArray(tplRows) ? (tplRows as WorkspaceSkillRow[]) : [];
      const matched = resolveMatchingDocumentTemplate({
        templates: activeTemplates,
        title: req.title,
        content: markdown,
        materialKind: req.jobKind === "compose_paper" ? "exam" : "homework",
      });
      if (matched) {
        const normalizedSpec = normalizeDocumentTemplateSpec(matched.template_spec_json);
        templateSpec = { ...normalizedSpec, page_layout: req.pageLayout };
        appliedTemplateName = matched.name;
      }
    } catch {
      // non-fatal
    }

    const endpoint = resolvedFmt === "word_docx" ? "/generate/docx" : "/compile/latex";
    const studioPayload: Record<string, unknown> = {
      workspace_id: workspaceId,
      title: req.title,
      subtitle: [req.className, req.subject].filter(Boolean).join(" · ") || undefined,
      content_markdown: markdown,
      ...(answerKey ? { answer_key: answerKey } : {}),
      include_exam_header: req.includeExamHeader,
      no_essay_underlines: true,
      add_solve_prefix: false,
      page_layout: req.pageLayout,
      ...(templateSpec ? { template_spec: templateSpec } : {}),
    };

    let studioRes = await callDocStudio(endpoint, studioPayload, 65_000);
    // If LaTeX PDF compile fails due to malformed formula, gracefully fall back to Word DOCX
    if ((!studioRes || studioRes.ok === false) && endpoint === "/compile/latex") {
      const fallbackRes = await callDocStudio("/generate/docx", studioPayload, 45_000);
      if (fallbackRes && fallbackRes.ok !== false) {
        studioRes = fallbackRes;
      }
    }

    const doneIso = new Date().toISOString();
    const artifactId = `art-hl-${runId.replace(/[^A-Za-z0-9]/g, "").slice(-12)}`;
    const storagePath = safeTrim(studioRes?.storage_path || studioRes?.object_key, 320);
    const signedUrl = safeTrim(studioRes?.signed_url || studioRes?.download_url, 1200);
    const actualFmt: "pdf" | "docx" | "md" =
      String(studioRes?.file_name || storagePath).toLowerCase().endsWith(".docx")
        ? "docx"
        : String(studioRes?.file_name || storagePath).toLowerCase().endsWith(".pdf")
          ? "pdf"
          : storagePath
            ? (resolvedFmt === "word_docx" ? "docx" : "pdf")
            : "md";
    const fileName =
      safeTrim(studioRes?.file_name, 140) ||
      `${req.title.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 48)}.${actualFmt}`;
    const mimeType =
      actualFmt === "pdf"
        ? "application/pdf"
        : actualFmt === "docx"
          ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          : "text/markdown";
    const sizeBytes =
      Number(studioRes?.size_bytes || studioRes?.file_size || 0) ||
      new TextEncoder().encode(markdown).byteLength;

    // Persist durable artifact row so it is always visible in Materials & Ready Shelf
    await adminDb.from("artifacts").upsert(
      {
        workspace_id: workspaceId,
        artifact_id: artifactId,
        title: req.title,
        relative_path: storagePath || `artifacts/${artifactId}.${actualFmt}`,
        storage_bucket: storagePath ? "edupi-materials" : null,
        storage_object_key: storagePath || null,
        origin: "preparation",
        access: "editable",
        size_bytes: sizeBytes,
        revision: 1,
        artifact: {
          content: markdown,
          answer_key: answerKey || undefined,
          format: actualFmt,
          file_name: fileName,
          mime_type: mimeType,
          storage_path: storagePath || undefined,
          signed_url: signedUrl || undefined,
          headless_run_id: runId,
          headless_job_kind: req.jobKind,
          applied_template: appliedTemplateName,
        },
        external_send: false,
        updated_at: doneIso,
      },
      { onConflict: "workspace_id,artifact_id" },
    );

    const deliverable: HeadlessJobDeliverable = {
      artifact_id: artifactId,
      title: req.title,
      file_name: fileName,
      format: actualFmt,
      mime_type: mimeType,
      storage_path: storagePath,
      signed_url: signedUrl,
      size_bytes: sizeBytes,
      preview_excerpt:
        actualFmt === "md"
          ? markdown.trim().slice(0, 600)
          : markdown.replace(/[#*_`$>]/g, "").replace(/\s+/g, " ").trim().slice(0, 200),
      applied_template: appliedTemplateName,
      ready_for_one_tap_render: actualFmt === "md",
    };

    await adminDb
      .from("core_preparation_runs")
      .update({
        status: "completed",
        deliverables_json: [deliverable],
        error_message: null,
        completed_at: doneIso,
        updated_at: doneIso,
      })
      .eq("workspace_id", workspaceId)
      .eq("run_id", runId);

    return deliverable;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err || "后台任务执行失败");
    const failIso = new Date().toISOString();
    await adminDb
      .from("core_preparation_runs")
      .update({
        status: "failed",
        error_message: errMsg.slice(0, 300),
        completed_at: failIso,
        updated_at: failIso,
      })
      .eq("workspace_id", workspaceId)
      .eq("run_id", runId);
    throw err;
  }
}

export async function enqueueHeadlessJob(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userId: string;
  rawBody: Record<string, unknown>;
  cloudCfg: CloudLlmConfigLite | null;
}): Promise<{ ok: boolean; job: HeadlessJobView; external_send: false }> {
  const { adminDb, workspaceId, userId, rawBody, cloudCfg } = params;
  const req = normalizeHeadlessJobRequest(rawBody);
  const runId = `hl-${crypto.randomUUID().slice(0, 12)}`;
  const nowIso = new Date().toISOString();

  const { error: insertErr } = await adminDb.from("core_preparation_runs").insert({
    run_id: runId,
    workspace_id: workspaceId,
    title: req.title,
    class_name: req.className,
    subject: req.subject,
    target_date: beijingDateIso(),
    capability_id: req.capabilityId,
    status: "queued",
    attempt: 1,
    input_json: {
      job_kind: req.jobKind,
      student_name: req.studentName || null,
      requested_format: req.requestedFormat,
      include_exam_header: req.includeExamHeader,
      page_layout: req.pageLayout,
      prompt: req.prompt.slice(0, 4000),
      prompt_preview: req.prompt.slice(0, 300),
      content_markdown: req.contentMarkdown ? req.contentMarkdown.slice(0, 24_000) : "",
      answer_key: req.answerKey ? req.answerKey.slice(0, 10_000) : "",
      retried_from_run_id: safeTrim(rawBody.retried_from_run_id, 80) || null,
      headless: true,
    },
    deliverables_json: [],
    evidence_gaps: [],
    external_send: false,
    started_at: nowIso,
    created_by: userId,
    created_at: nowIso,
    updated_at: nowIso,
  });

  if (insertErr) {
    throw new Error(`创建后台任务失败：${insertErr.message}`);
  }

  const runPromise = executeHeadlessJobRun({
    adminDb,
    workspaceId,
    runId,
    req,
    cloudCfg,
  });

  // Use EdgeRuntime.waitUntil for non-blocking background jobs when requested and available
  const edgeRuntime = (
    globalThis as { EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void } }
  ).EdgeRuntime;
  if (req.runAsync && edgeRuntime && typeof edgeRuntime.waitUntil === "function") {
    edgeRuntime.waitUntil(runPromise.catch(() => {}));
    return {
      ok: true,
      job: {
        run_id: runId,
        job_kind: req.jobKind,
        capability_id: req.capabilityId,
        title: req.title,
        class_name: req.className,
        subject: req.subject,
        status: "running",
        error_message: null,
        deliverable: null,
        started_at: nowIso,
        completed_at: null,
        updated_at: nowIso,
      },
      external_send: false,
    };
  }

  // Synchronous path (e.g. deterministic paper compose or local test runner)
  const deliverable = await runPromise;
  const doneIso = new Date().toISOString();
  return {
    ok: true,
    job: {
      run_id: runId,
      job_kind: req.jobKind,
      capability_id: req.capabilityId,
      title: req.title,
      class_name: req.className,
      subject: req.subject,
      status: "completed",
      error_message: null,
      deliverable,
      started_at: nowIso,
      completed_at: doneIso,
      updated_at: doneIso,
    },
    external_send: false,
  };
}

export const HEADLESS_STALE_TIMEOUT_MS = 10 * 60_000;

export function isHeadlessJobStale(
  row: Record<string, unknown>,
  nowMs = Date.now(),
): boolean {
  const st = String(row.status || "");
  if (st !== "queued" && st !== "running") return false;
  const tsRaw = String(row.updated_at || row.started_at || row.created_at || "");
  const tsMs = Date.parse(tsRaw);
  if (!Number.isFinite(tsMs)) return false;
  return nowMs - tsMs > HEADLESS_STALE_TIMEOUT_MS;
}

export function buildRetryHeadlessJobPayload(params: {
  existingRow: Record<string, unknown>;
  artifactContent?: string | null;
  artifactAnswerKey?: string | null;
  targetFormat?: "latex_pdf" | "word_docx" | "auto" | null;
}): Record<string, unknown> {
  const { existingRow, artifactContent, artifactAnswerKey, targetFormat } = params;
  const input =
    existingRow.input_json && typeof existingRow.input_json === "object"
      ? (existingRow.input_json as Record<string, unknown>)
      : {};
  const capId = String(existingRow.capability_id || "headless:generate_doc");
  const rawKind = safeTrim(input.job_kind, 40) || capId.replace(/^(?:headless|auto):/u, "");
  const deliverables = Array.isArray(existingRow.deliverables_json)
    ? (existingRow.deliverables_json as Array<Record<string, unknown>>)
    : [];
  const primaryDeliv = deliverables[0] && typeof deliverables[0] === "object" ? deliverables[0] : null;
  const fallbackExcerpt = safeTrim(primaryDeliv?.preview_excerpt, 2000);
  const storedMarkdown = safeTrim(artifactContent, 28_000) || safeTrim(input.content_markdown, 28_000);
  const storedAnswerKey = safeTrim(artifactAnswerKey, 12_000) || safeTrim(input.answer_key, 12_000);
  const storedPrompt =
    safeTrim(input.prompt, 4000) ||
    safeTrim(input.prompt_preview, 1000) ||
    safeTrim(input.summary, 1000) ||
    fallbackExcerpt ||
    `请重新整理并排版：${safeTrim(existingRow.title, 120) || "教学文档"}`;

  let nextFormat: "latex_pdf" | "word_docx" | "auto" = "auto";
  if (targetFormat === "latex_pdf" || targetFormat === "word_docx") {
    nextFormat = targetFormat;
  } else {
    const prevReqFmt = safeTrim(input.requested_format, 24);
    if (prevReqFmt === "latex_pdf" || prevReqFmt === "word_docx") {
      nextFormat = prevReqFmt;
    }
  }

  return {
    job_kind: rawKind,
    title: safeTrim(existingRow.title, 140) || "教学文档生成",
    prompt: storedPrompt,
    content_markdown: storedMarkdown,
    answer_key: storedAnswerKey,
    class_name: safeTrim(existingRow.class_name, 60),
    subject: safeTrim(existingRow.subject, 40),
    student_name: safeTrim(input.student_name, 60),
    format: nextFormat,
    include_exam_header: input.include_exam_header === true,
    page_layout: input.page_layout === "a3_two_col" ? "a3_two_col" : "a4_portrait",
    retried_from_run_id: safeTrim(existingRow.run_id, 80),
  };
}

export async function retryOrConvertHeadlessJob(params: {
  adminDb: AdminDb;
  workspaceId: string;
  userId: string;
  runId: string;
  targetFormat?: "latex_pdf" | "word_docx" | "auto" | null;
  cloudCfg: CloudLlmConfigLite | null;
}): Promise<{ ok: boolean; job: HeadlessJobView; external_send: false }> {
  const { adminDb, workspaceId, userId, runId, targetFormat, cloudCfg } = params;
  const cleanRunId = safeTrim(runId, 80);
  if (!cleanRunId) {
    throw new Error("缺少要重试或转换的后台任务编号");
  }
  const { data: existingRow, error } = await adminDb
    .from("core_preparation_runs")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("run_id", cleanRunId)
    .maybeSingle();
  if (error || !existingRow) {
    throw new Error("未找到对应的后台成稿记录");
  }

  let artifactContent = "";
  let artifactAnswerKey = "";
  const deliverables = Array.isArray(existingRow.deliverables_json)
    ? (existingRow.deliverables_json as Array<Record<string, unknown>>)
    : [];
  const primaryArtifactId = safeTrim(deliverables[0]?.artifact_id, 80);
  if (primaryArtifactId) {
    const { data: artRow } = await adminDb
      .from("artifacts")
      .select("artifact")
      .eq("workspace_id", workspaceId)
      .eq("artifact_id", primaryArtifactId)
      .maybeSingle();
    const artObj =
      artRow && typeof artRow.artifact === "object" && artRow.artifact
        ? (artRow.artifact as Record<string, unknown>)
        : null;
    if (artObj) {
      artifactContent = safeTrim(artObj.content, 28_000);
      artifactAnswerKey = safeTrim(artObj.answer_key, 12_000);
    }
  }

  const nextPayload = buildRetryHeadlessJobPayload({
    existingRow: existingRow as Record<string, unknown>,
    artifactContent,
    artifactAnswerKey,
    targetFormat: targetFormat ?? null,
  });

  return enqueueHeadlessJob({
    adminDb,
    workspaceId,
    userId,
    rawBody: nextPayload,
    cloudCfg,
  });
}

export async function listHeadlessJobs(
  adminDb: AdminDb,
  workspaceId: string,
  limit = 16,
): Promise<{ ok: true; jobs: HeadlessJobView[]; external_send: false }> {
  const safeLimit = Math.max(1, Math.min(40, Math.round(limit)));
  const { data } = await adminDb
    .from("core_preparation_runs")
    .select("*")
    .eq("workspace_id", workspaceId)
    .or("capability_id.like.headless:%,capability_id.like.auto:%")
    .order("updated_at", { ascending: false })
    .limit(safeLimit);

  const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
  const nowMs = Date.now();
  const staleIds: string[] = [];
  for (const row of rows) {
    if (isHeadlessJobStale(row, nowMs)) {
      const rid = safeTrim(row.run_id, 80);
      if (rid) staleIds.push(rid);
      row.status = "failed";
      row.error_message = "云端排版超时，点「重新生成」可立即重试";
      row.updated_at = new Date(nowMs).toISOString();
    }
  }
  if (staleIds.length > 0) {
    const failIso = new Date(nowMs).toISOString();
    await adminDb
      .from("core_preparation_runs")
      .update({
        status: "failed",
        error_message: "云端排版超时，点「重新生成」可立即重试",
        completed_at: failIso,
        updated_at: failIso,
      })
      .eq("workspace_id", workspaceId)
      .in("run_id", staleIds)
      .in("status", ["queued", "running"])
      .catch(() => {});
  }

  return {
    ok: true,
    jobs: rows.map(mapHeadlessRunToJobView),
    external_send: false,
  };
}

// ============================================================================
// 4. Silent L4 Background Draft Staging (Decoupled from Phone Push!)
// ============================================================================

export async function runSilentL4BackgroundDrafting(params: {
  adminDb: AdminDb;
  workspaceId: string;
  nowMs?: number;
}): Promise<{ drafted: boolean; run_id: string | null; title: string | null }> {
  const { adminDb, workspaceId } = params;
  const nowMs = params.nowMs ?? Date.now();
  const todayIso = beijingDateIso(nowMs);
  const nowIso = new Date(nowMs).toISOString();

  try {
    // Check top pending high-priority signal in `l5_signal_inbox` that hasn't been drafted today
    const { data: sigRows } = await adminDb
      .from("l5_signal_inbox")
      .select("signal_id,source_kind,title,summary,due_date,action_kind,priority,raw_context_json")
      .eq("workspace_id", workspaceId)
      .eq("status", "pending")
      .gte("priority", 68)
      .order("priority", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(3);

    const topSig = Array.isArray(sigRows) && sigRows.length > 0 ? sigRows[0] : null;
    if (!topSig) return { drafted: false, run_id: null, title: null };

    const runId = `auto-l4-${todayIso.replace(/-/g, "")}-${stableShortHash(String(topSig.signal_id))}`;
    const { data: existing } = await adminDb
      .from("core_preparation_runs")
      .select("run_id")
      .eq("workspace_id", workspaceId)
      .eq("run_id", runId)
      .maybeSingle();
    if (existing) {
      return { drafted: false, run_id: runId, title: null };
    }

    const ctx = topSig.raw_context_json && typeof topSig.raw_context_json === "object"
      ? (topSig.raw_context_json as Record<string, unknown>)
      : {};
    const draftTitle = `自动备好：${safeTrim(topSig.title, 90)}`;
    const { error } = await adminDb.from("core_preparation_runs").insert({
      run_id: runId,
      workspace_id: workspaceId,
      title: draftTitle,
      class_name: safeTrim(ctx.class_name, 60),
      subject: safeTrim(ctx.subject, 40),
      target_date: topSig.due_date && /^\d{4}-\d{2}-\d{2}$/u.test(String(topSig.due_date))
        ? String(topSig.due_date)
        : todayIso,
      capability_id: "auto:l4_silent_prep",
      status: "completed",
      attempt: 1,
      input_json: {
        signal_id: topSig.signal_id,
        source_kind: topSig.source_kind,
        action_kind: topSig.action_kind,
        silent_auto_draft: true,
      },
      deliverables_json: [
        {
          title: draftTitle,
          format: "md",
          preview_excerpt: safeTrim(topSig.summary, 240) || "系统已根据最新教学数据提前备好草稿，随时查看或一键排版。",
          ready_for_one_tap_render: true,
        },
      ],
      evidence_gaps: [],
      external_send: false,
      started_at: nowIso,
      completed_at: nowIso,
      updated_at: nowIso,
    });

    if (error) return { drafted: false, run_id: null, title: null };
    return { drafted: true, run_id: runId, title: draftTitle };
  } catch (err) {
    console.warn("[event-bus] runSilentL4BackgroundDrafting skipped:", err);
    return { drafted: false, run_id: null, title: null };
  }
}
