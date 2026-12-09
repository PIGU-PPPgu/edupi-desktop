/**
 * M85-C + M85-A: Domain route module — Homeroom Operations
 * (Weekly Homeroom Digest, Source Health, Student Parent-Talk Brief & Log,
 *  Ingest Reflexes, Batch Homeroom Intake Text/Photo, External Event Ingest).
 */

import { ApiError, json, type requireWorkspaceAdmin } from "../_shared/http.ts";
import {
  commitBatchHomeroomIntakeCloud,
  enrichBatchIntakeWithLlmFallback,
  normalizePhotoOcrToIntakeText,
  parseBatchHomeroomIntake,
  type BatchDutySlotHint,
  type BatchIntakeDraftItem,
  type BatchRosterStudent,
} from "./batch-intake.ts";
import { StudioLogicError } from "./classroom-studios.ts";
import {
  evaluateDocumentIntakeReflex,
  executeReflexActionCloud,
  persistReflexActionChainIfNeeded,
  runStudentEventReflexCloud,
} from "./ingest-reflex.ts";
import {
  fetchStudentParentTalkBriefCloud,
  recordParentTalkLogCloud,
} from "./parent-talk-brief.ts";
import { fetchWorkspaceSourceHealthCloud } from "./source-health.ts";
import {
  applyWeeklyDigestActionCloud,
  fetchWeeklyHomeroomDigestCloud,
} from "./weekly-digest.ts";
import { normalizeWorkspaceUiConfig } from "./workspace-ui-config.ts";
import type { CloudLlmConfigLike } from "./l4-engine.ts";

type WorkspaceContext = Awaited<ReturnType<typeof requireWorkspaceAdmin>>;
type AdminDb = WorkspaceContext["adminDb"];

export interface HomeroomOpsRouteDeps {
  text: (value: unknown, max?: number) => string | null;
  resolveCloudLlmConfig: (
    adminDb: AdminDb,
    workspaceId: string,
    userEmail?: string | null,
  ) => Promise<CloudLlmConfigLike | null>;
  ocrImagesWithQwenVision: (imageDataUrls: string[], hint?: string) => Promise<string>;
}

export async function handleHomeroomOpsGet(
  mode: string | null,
  params: URLSearchParams,
  context: WorkspaceContext,
  deps: Pick<HomeroomOpsRouteDeps, "text">,
): Promise<Response | null> {
  const { text } = deps;

  if (mode === "weekly_homeroom_digest") {
    const className = text(params.get("class_name"), 64) || null;
    const rawOffset = Number.parseInt(String(params.get("week_offset") || "0"), 10);
    const weekOffset = Number.isFinite(rawOffset) ? Math.max(-8, Math.min(0, rawOffset)) : 0;
    const digest = await fetchWeeklyHomeroomDigestCloud({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      className,
      weekOffset,
    });
    return json(digest);
  }

  if (mode === "connector_health") {
    const health = await fetchWorkspaceSourceHealthCloud(
      context.adminDb,
      context.workspaceId,
    );
    return json(health);
  }

  if (mode === "student_parent_brief") {
    const studentId = text(params.get("student_id"), 120) || null;
    const studentName = text(params.get("student_name"), 80) || null;
    const className = text(params.get("class_name"), 64) || null;
    const rawDays = Number.parseInt(String(params.get("window_days") || "30"), 10);
    const windowDays = Number.isFinite(rawDays) ? Math.max(7, Math.min(90, rawDays)) : 30;
    if (!studentId && !studentName) {
      throw new ApiError(400, "invalid_request", "请提供 student_id 或 student_name");
    }
    const brief = await fetchStudentParentTalkBriefCloud({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      studentId,
      studentName,
      className,
      windowDays,
    });
    return json(brief);
  }

  return null;
}

export async function handleHomeroomOpsPost(
  action: string | null,
  body: Record<string, unknown>,
  context: WorkspaceContext,
  deps: HomeroomOpsRouteDeps,
): Promise<Response | null> {
  const { text, resolveCloudLlmConfig, ocrImagesWithQwenVision } = deps;

  if (action === "reflex_evaluate") {
    const source = text(body.source, 32) || "student_event";
    if (source === "document") {
      const docText = typeof body.text === "string" ? body.text.trim().slice(0, 12000) : "";
      if (!docText) {
        throw new ApiError(400, "missing_text", "请提供文档或通知正文");
      }
      const reflex = evaluateDocumentIntakeReflex({
        title: text(body.title, 160) || null,
        fileName: text(body.file_name, 160) || null,
        text: docText,
        className: text(body.class_name, 64) || null,
        sourceRef: text(body.source_ref, 120) || null,
      });
      if (reflex.level === "action") {
        await persistReflexActionChainIfNeeded(context.adminDb, context.workspaceId, reflex);
      }
      return json({ ok: true, reflex, external_send: false });
    }
    const summary = text(body.summary, 600);
    if (!summary) {
      throw new ApiError(400, "missing_summary", "请提供观察内容");
    }
    const studentIds = Array.isArray(body.student_ids)
      ? body.student_ids.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 12)
      : [];
    const studentNames = Array.isArray(body.student_names)
      ? body.student_names.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 12)
      : [];
    const reflex = await runStudentEventReflexCloud(context.adminDb, context.workspaceId, {
      eventId: text(body.event_id, 80) || null,
      studentIds,
      studentNames,
      className: text(body.class_name, 64) || null,
      kind: text(body.kind, 32) || "interaction",
      summary,
      topic: text(body.topic, 120) || null,
      observedOn: text(body.observed_on, 20) || null,
    });
    return json({ ok: true, reflex, external_send: false });
  }

  if (action === "reflex_execute_action") {
    const kind = text(body.kind, 48);
    if (!kind) {
      throw new ApiError(400, "missing_kind", "请指定要执行的建议动作类型");
    }
    const payload =
      body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
        ? (body.payload as Record<string, unknown>)
        : {};
    try {
      const exec = await executeReflexActionCloud(context.adminDb, context.workspaceId, context.user.id, {
        kind,
        payload,
        chainId: text(body.chain_id, 80) || null,
        proposalId: text(body.proposal_id, 80) || null,
      });
      return json(exec.body, exec.status);
    } catch (err) {
      if (err instanceof StudioLogicError) {
        return json({ ok: false, error: err.code, message: err.message, external_send: false }, err.status);
      }
      throw err;
    }
  }

  // ---- M82-A Batch multi-intent homeroom intake (text / voice_asr transcript -> preview -> commit + reflex) ----
  if (action === "batch_intake_parse") {
    const rawText = typeof body.text === "string" ? body.text.trim().slice(0, 2000) : "";
    if (!rawText) {
      throw new ApiError(400, "missing_text", "请先输入或说出要记录的班务内容");
    }
    const defaultClassName = text(body.default_class_name, 64) || null;
    const useLlmFallback = body.use_llm_fallback === true;

    const [rosterRes, studioRes, uiCfgRes] = await Promise.all([
      context.adminDb
        .from("student_profiles")
        .select("student_id,name,class_name")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .limit(400),
      context.adminDb
        .from("classroom_studios")
        .select("class_name,kind,state_json")
        .eq("workspace_id", context.workspaceId)
        .in("kind", ["points", "duty"])
        .limit(40),
      context.adminDb
        .from("workspace_ui_config")
        .select("config_json")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
    ]);

    const roster: BatchRosterStudent[] = Array.isArray(rosterRes.data)
      ? (rosterRes.data as BatchRosterStudent[])
      : [];
    const groupNamesByClass: Record<string, string[]> = {};
    const dutySlots: BatchDutySlotHint[] = [];

    for (const row of (studioRes.data || []) as Array<{
      class_name?: string;
      kind?: string;
      state_json?: Record<string, unknown>;
    }>) {
      const cls = String(row.class_name || "").trim();
      if (!cls || !row.state_json) continue;
      if (row.kind === "points" && Array.isArray(row.state_json.students)) {
        const gs = new Set<string>();
        for (const st of row.state_json.students as Array<{ group?: string }>) {
          const g = String(st?.group || "").trim();
          if (g) gs.add(g);
        }
        if (gs.size > 0) groupNamesByClass[cls] = Array.from(gs);
      }
      if (row.kind === "duty" && Array.isArray(row.state_json.slots)) {
        (row.state_json.slots as Array<{ date?: string; unit?: string; done?: boolean; note?: string }>).forEach(
          (sl, idx) => {
            const dt = String(sl?.date || "").trim();
            if (/^\d{4}-\d{2}-\d{2}$/u.test(dt)) {
              dutySlots.push({
                class_name: cls,
                slot_index: idx,
                date: dt,
                unit: typeof sl.unit === "string" ? sl.unit : undefined,
                done: Boolean(sl.done),
                note: typeof sl.note === "string" ? sl.note : undefined,
              });
            }
          },
        );
      }
    }

    const uiCfg = normalizeWorkspaceUiConfig(uiCfgRes.data?.config_json);
    const mentorEnabled = uiCfg.enabled_modules?.mentor_pair === true;
    const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

    let parsed = parseBatchHomeroomIntake({
      text: rawText,
      roster,
      defaultClassName,
      nowIso: todayIso,
      groupNamesByClass,
      dutySlots,
      mentorEnabled,
    });

    if (useLlmFallback && parsed.unparsed_clauses.some((c) => c.length >= 6)) {
      try {
        const cloudCfg = await resolveCloudLlmConfig(
          context.adminDb,
          context.workspaceId,
          context.user.email,
        );
        if (cloudCfg?.apiKey) {
          parsed = await enrichBatchIntakeWithLlmFallback({
            baseResult: parsed,
            roster,
            defaultClassName,
            nowIso: todayIso,
            cloudCfg: {
              baseUrl: cloudCfg.baseUrl,
              apiKey: cloudCfg.apiKey,
              modelId: cloudCfg.modelId,
            },
          });
        }
      } catch {
        // Keep deterministic result on optional fallback failure
      }
    }

    const availableClasses = Array.from(
      new Set(roster.map((s) => (s.class_name ? s.class_name.trim() : "")).filter(Boolean)),
    );
    return json({ ...parsed, available_classes: availableClasses });
  }

  // ---- M84-C Photo/Sheet OCR -> Deterministic Batch Homeroom Intake Preview ----
  if (action === "batch_intake_parse_photo") {
    const rawDataUrl = typeof body.image_data_url === "string" ? body.image_data_url.trim() : "";
    const rawB64 = typeof body.image_base64 === "string" ? body.image_base64.trim() : "";
    const rawMime = text(body.mime_type, 40) || "image/jpeg";
    const safeMime = /^image\/(?:jpeg|jpg|png|webp)$/iu.test(rawMime) ? rawMime.toLowerCase() : "image/jpeg";
    const imageDataUrl = rawDataUrl
      ? rawDataUrl
      : rawB64
        ? `data:${safeMime};base64,${rawB64}`
        : "";

    if (!imageDataUrl || !/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/iu.test(imageDataUrl)) {
      throw new ApiError(400, "missing_image", "请先拍摄或选择一张清晰的作业表、成绩单或请假条图片");
    }
    if (imageDataUrl.length > 6_000_000) {
      throw new ApiError(413, "image_too_large", "图片过大，请压缩或重新拍摄后再试");
    }

    // Strict BYOK / Owner policy check (never leak server vision quota to unconfigured beta accounts)
    const cloudCfg = await resolveCloudLlmConfig(
      context.adminDb,
      context.workspaceId,
      context.user.email,
    );
    if (!cloudCfg?.apiKey) {
      throw new ApiError(
        402,
        "byok_required",
        "请先在「设置 → AI 模型」中配置您自己的模型 API Key 后再使用拍照识别。",
      );
    }

    const defaultClassName = text(body.default_class_name, 64) || null;
    const hint = text(body.hint, 160) ||
      "这是一张班主任日常记录图片（作业缺交表、小测成绩单、值日表或请假条）。请逐行准确提取学生姓名、班级、分数、缺交/表扬/请假/扣加分事实，严禁编造图片中不存在的学生姓名。";

    let ocrText = "";
    if (cloudCfg.source === "server_default") {
      ocrText = await ocrImagesWithQwenVision([imageDataUrl], hint);
    } else {
      try {
        const resp = await fetch(`${cloudCfg.baseUrl.replace(/\/+$/u, "")}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cloudCfg.apiKey}`,
          },
          body: JSON.stringify({
            model: cloudCfg.modelId,
            temperature: 0.1,
            max_tokens: 1800,
            messages: [
              {
                role: "system",
                content:
                  "你是高精度班务图片 OCR 助手。请忠实提取图片中的学生姓名、缺交/请假/分数/扣加分与通知事实，表格按 Markdown 表格输出，严禁编造。",
              },
              {
                role: "user",
                content: [
                  { type: "text", text: hint },
                  { type: "image_url", image_url: { url: imageDataUrl } },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(30_000),
        });
        if (resp.ok) {
          const j = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
          ocrText = String(j?.choices?.[0]?.message?.content || "").trim().slice(0, 8000);
        }
      } catch {
        ocrText = "";
      }
    }

    if (!ocrText) {
      throw new ApiError(
        422,
        "photo_ocr_empty",
        "未能识别出图片中的清晰文字，请调整光线后重拍，或改用语音/文字输入。",
      );
    }

    const normalizedText = normalizePhotoOcrToIntakeText(ocrText);
    const [rosterRes, studioRes, uiCfgRes] = await Promise.all([
      context.adminDb
        .from("student_profiles")
        .select("student_id,name,class_name")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .limit(400),
      context.adminDb
        .from("classroom_studios")
        .select("class_name,kind,state_json")
        .eq("workspace_id", context.workspaceId)
        .in("kind", ["points", "duty"])
        .limit(40),
      context.adminDb
        .from("workspace_ui_config")
        .select("config_json")
        .eq("workspace_id", context.workspaceId)
        .maybeSingle(),
    ]);

    const roster: BatchRosterStudent[] = Array.isArray(rosterRes.data)
      ? (rosterRes.data as BatchRosterStudent[])
      : [];
    const groupNamesByClass: Record<string, string[]> = {};
    const dutySlots: BatchDutySlotHint[] = [];
    for (const row of (studioRes.data || []) as Array<{
      class_name?: string;
      kind?: string;
      state_json?: Record<string, unknown>;
    }>) {
      const cls = String(row.class_name || "").trim();
      if (!cls || !row.state_json) continue;
      if (row.kind === "points" && Array.isArray(row.state_json.students)) {
        const gs = new Set<string>();
        for (const st of row.state_json.students as Array<{ group?: string }>) {
          const g = String(st?.group || "").trim();
          if (g) gs.add(g);
        }
        if (gs.size > 0) groupNamesByClass[cls] = Array.from(gs);
      }
      if (row.kind === "duty" && Array.isArray(row.state_json.slots)) {
        (row.state_json.slots as Array<{ date?: string; unit?: string; done?: boolean; note?: string }>).forEach(
          (sl, idx) => {
            const dt = String(sl?.date || "").trim();
            if (/^\d{4}-\d{2}-\d{2}$/u.test(dt)) {
              dutySlots.push({
                class_name: cls,
                slot_index: idx,
                date: dt,
                unit: typeof sl.unit === "string" ? sl.unit : undefined,
                done: Boolean(sl.done),
                note: typeof sl.note === "string" ? sl.note : undefined,
              });
            }
          },
        );
      }
    }

    const uiCfg = normalizeWorkspaceUiConfig(uiCfgRes.data?.config_json);
    const mentorEnabled = uiCfg.enabled_modules?.mentor_pair === true;
    const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

    const parsed = parseBatchHomeroomIntake({
      text: normalizedText || ocrText.slice(0, 1900),
      roster,
      defaultClassName,
      nowIso: todayIso,
      groupNamesByClass,
      dutySlots,
      mentorEnabled,
    });
    const availableClasses = Array.from(
      new Set(roster.map((s) => (s.class_name ? s.class_name.trim() : "")).filter(Boolean)),
    );
    return json({
      ...parsed,
      ocr_text: ocrText,
      normalized_text: normalizedText,
      available_classes: availableClasses,
      external_send: false,
    });
  }

  if (action === "batch_intake_commit") {
    if (!Array.isArray(body.items) || body.items.length === 0) {
      throw new ApiError(400, "missing_items", "请至少勾选一条要写入的记录");
    }
    const items = body.items.slice(0, 20) as BatchIntakeDraftItem[];
    const idempotencyKey = text(body.idempotency_key, 64) || null;
    const out = await commitBatchHomeroomIntakeCloud({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      items,
      idempotencyKey,
    });
    return json(out);
  }

  // ---- M83-A Weekly Homeroom Digest apply actions (idempotent tasks + comment evidence) ----
  if (action === "weekly_digest_apply") {
    const rawKind = text(body.action_kind, 40);
    if (
      rawKind !== "create_task" &&
      rawKind !== "create_all_tasks" &&
      rawKind !== "append_comment_evidence"
    ) {
      throw new ApiError(400, "invalid_action_kind", "不支持的周报操作类型");
    }
    const res = await applyWeeklyDigestActionCloud({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userId: context.user.id,
      actionKind: rawKind,
      weekStart: text(body.week_start, 16) || null,
      className: text(body.class_name, 64) || null,
      tasks: Array.isArray(body.tasks)
        ? (body.tasks as Array<{ id?: string; title: string; due_date?: string | null; note?: string | null }>)
        : undefined,
      evidenceItems: Array.isArray(body.evidence_items)
        ? (body.evidence_items as Array<{ student_name: string; class_name?: string | null; bullet: string }>)
        : undefined,
    });
    return json(res, res.ok === false ? 400 : 200);
  }

  // Clean bridge endpoint allowing Desktop folder watcher, DingTalk feeder, or sibling Core l5-engine to push events
  if (action === "l4_ingest_external_event") {
    const trigRaw = text(body.trigger_kind, 32) || "desktop_file";
    const validTrigs = new Set(["dingtalk_deadline", "desktop_file", "weak_signal_streak", "pre_class_prep"]);
    const triggerKind = validTrigs.has(trigRaw) ? trigRaw : "desktop_file";
    const sourceRef = text(body.source_ref, 120);
    const title = text(body.title, 140);
    if (!sourceRef || !title) {
      throw new ApiError(400, "missing_fields", "缺少 source_ref 或 title");
    }
    const summary = text(body.summary, 320) || "";
    const className = text(body.class_name, 48) || "";
    const chainId = `l4c_ext_${sourceRef.replace(/[^a-zA-Z0-9]/g, "").slice(0, 20)}_${Date.now().toString(36).slice(-4)}`;
    const { data: saved, error: sErr } = await context.adminDb
      .from("l4_action_chains")
      .upsert(
        {
          chain_id: chainId,
          workspace_id: context.workspaceId,
          trigger_kind: triggerKind,
          source_ref: sourceRef,
          class_name: className,
          title,
          summary,
          status: "detected",
          priority: typeof body.priority === "number" ? Math.max(0, Math.min(100, Math.trunc(body.priority))) : 75,
          facts_json: body.facts_json && typeof body.facts_json === "object" ? body.facts_json : {},
          proposals_json: Array.isArray(body.proposals_json) ? body.proposals_json : [],
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,trigger_kind,source_ref" },
      )
      .select("*")
      .single();
    if (sErr) throw new ApiError(500, "db_error", `写入外部感知事件失败：${sErr.message}`);
    return json({ ok: true, chain: saved, external_send: false });
  }

  if (action === "parent_talk_log") {
    const studentId = text(body.student_id, 120) || null;
    const studentName = text(body.student_name, 80);
    const className = text(body.class_name, 64) || null;
    const summary = text(body.summary, 600);
    if (!studentName) {
      throw new ApiError(400, "invalid_request", "请提供学生姓名");
    }
    if (!summary) {
      throw new ApiError(400, "invalid_request", "请填写谈话记录摘要");
    }
    const createFollowupTask = body.create_followup_task === true;
    const rawDays =
      typeof body.followup_days === "number" && Number.isFinite(body.followup_days)
        ? Math.trunc(body.followup_days)
        : 7;
    const idempotencyKey = text(body.idempotency_key, 120) || null;
    const result = await recordParentTalkLogCloud({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      studentId,
      studentName,
      className,
      summary,
      createFollowupTask,
      followupDays: rawDays,
      idempotencyKey,
    });
    return json(result);
  }

  return null;
}
