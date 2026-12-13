/**
 * Domain route module — Mobile Push Token Registration, Reminder Scheduling &
 * Smart Calendar Import (parse_calendar_import / commit_calendar_import).
 * Extracted verbatim from edupi-mobile-chat/index.ts with zero HTTP/auth/CORS drift.
 */

import { ApiError, json, type requireWorkspaceAdmin } from "../_shared/http.ts";
import {
  diffMergeCalendarEvents,
  extractCalendarEventsWithAi,
  extractTextFromOfficeBase64,
} from "./calendar-pipeline.ts";
import { getBeijingNowParts, type CloudLlmConfigLike } from "./l4-engine.ts";

type WorkspaceContext = Awaited<ReturnType<typeof requireWorkspaceAdmin>>;
type AdminDb = WorkspaceContext["adminDb"];

export interface CalendarPushRouteDeps {
  text: (value: unknown, max?: number) => string | null;
  resolveCloudLlmConfig: (
    adminDb: AdminDb,
    workspaceId: string,
    userEmail?: string | null,
  ) => Promise<(CloudLlmConfigLike & { source?: string; fallbackModelId?: string }) | null>;
  scheduleBackground: (promise: Promise<void>) => void;
  runL4ProactiveScanForWorkspace: (
    adminDb: AdminDb,
    workspaceId: string,
    opts?: { generatePrepDraft?: boolean; sendPush?: boolean; forceEvaluate?: boolean },
  ) => Promise<unknown>;
}

export async function handleCalendarPushPost(
  action: string,
  body: Record<string, unknown>,
  context: WorkspaceContext,
  deps: CalendarPushRouteDeps,
): Promise<Response | null> {
  const { text, resolveCloudLlmConfig, scheduleBackground, runL4ProactiveScanForWorkspace } = deps;

  if (action === "register_push_token") {
    const deviceToken = text(body.device_token, 512);
    const platform = body.platform === "ios" || body.platform === "android" ? body.platform : null;
    const tokenType = body.token_type === "expo" || body.token_type === "apns" || body.token_type === "fcm"
      ? body.token_type
      : "expo";
    if (!deviceToken || !platform) throw new ApiError(400, "invalid_request", "推送令牌参数无效");
    const nowIso = new Date().toISOString();
    const isEnabled = body.enabled !== false;
    if (isEnabled) {
      // Disable any stale bindings of this physical device_token belonging to another user/workspace (prevents cross-tenant push leaks on shared devices)
      await context.adminDb
        .from("mobile_push_tokens")
        .update({ enabled: false, updated_at: nowIso })
        .eq("device_token", deviceToken)
        .eq("enabled", true)
        .or(`workspace_id.neq.${context.workspaceId},account_id.neq.${context.user.id}`);
    }
    const { error } = await context.adminDb
      .from("mobile_push_tokens")
      .upsert(
        {
          workspace_id: context.workspaceId,
          account_id: context.user.id,
          device_token: deviceToken,
          platform,
          token_type: tokenType,
          enabled: isEnabled,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,account_id,device_token" },
      );
    if (error) throw new ApiError(503, "push_unavailable", "推送令牌保存失败");
    return json({ ok: true, registered: true, updated_at: nowIso, external_send: false });
  }

  if (action === "schedule_reminder") {
    const title = text(body.title, 200);
    const bodyText = text(body.body, 500);
    const dedupeKey = text(body.dedupe_key, 200);
    if (!title || !bodyText || !dedupeKey) throw new ApiError(400, "invalid_request", "提醒参数无效");
    const reminderId = `rem-${crypto.randomUUID()}`;
    const { data, error } = await context.adminDb
      .from("reminder_notifications")
      .upsert(
        {
          workspace_id: context.workspaceId,
          reminder_id: reminderId,
          task_id: body.task_id ? text(body.task_id, 160) : null,
          session_id: body.session_id ? text(body.session_id, 160) : null,
          title,
          body: bodyText,
          due_at: body.due_at ? text(body.due_at, 64) : null,
          dedupe_key: dedupeKey,
        },
        { onConflict: "workspace_id,dedupe_key", ignoreDuplicates: true },
      )
      .select("*")
      .maybeSingle();
    if (error) throw new ApiError(503, "reminder_unavailable", "提醒创建失败");
    return json({ ok: true, deduplicated: !data, reminder: data || null, external_send: false });
  }

  // ============================================================================
  // Smart Calendar Import, AI Deep Interpretation & 3-Layer Cross-Time Dedup/Merge
  // ============================================================================
  if (action === "parse_calendar_import") {
    const rawTextInput = typeof body.raw_text === "string" ? body.raw_text.trim().slice(0, 32_000) : "";
    const imageDataUrl = typeof body.image_data_url === "string" && body.image_data_url.startsWith("data:image/")
      ? body.image_data_url
      : null;
    const fileBase64 = typeof body.file_base64 === "string" ? body.file_base64 : "";
    const fileName = typeof body.file_name === "string" ? body.file_name.trim().slice(0, 160) : "";
    const sourceTag = text(body.source_tag, 60) || (fileName ? fileName.replace(/\.[^.]+$/, "").slice(0, 32) : "行事历导入");
    const semesterStartDate = typeof body.semester_start_date === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(body.semester_start_date.trim())
      ? body.semester_start_date.trim()
      : null;
    const teacherRoleHint = typeof body.teacher_role_hint === "string" && body.teacher_role_hint.trim()
      ? body.teacher_role_hint.trim().slice(0, 300)
      : "中学/小学任课教师与班主任";

    let extractedFileText = "";
    if (fileBase64 && fileName) {
      extractedFileText = await extractTextFromOfficeBase64(fileBase64, fileName);
    }
    const combinedText = [rawTextInput, extractedFileText].filter(Boolean).join("\n\n").trim();
    if (!combinedText && !imageDataUrl) {
      throw new ApiError(400, "invalid_request", "请粘贴行事历文本、上传照片截图，或选择 Word/Excel/ICS/TXT 文件（扫描版 PDF 请截图后用拍照/选图导入）");
    }

    const [cloudCfg, existingRes] = await Promise.all([
      resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email),
      context.adminDb
        .from("education_inputs")
        .select("input_id,payload")
        .eq("workspace_id", context.workspaceId)
        .eq("input_kind", "calendar")
        .is("deleted_at", null)
        .limit(400),
    ]);
    if (!cloudCfg) {
      throw new ApiError(503, "llm_not_configured", "尚未配置云端解析模型，请先配置模型");
    }

    const allowServerVision = cloudCfg.source === "server_default";
    const qwenApiKey = allowServerVision ? (Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "") : "";
    const qwenBaseUrl = Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() || "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1";
    const bj = getBeijingNowParts();

    const parsed = await extractCalendarEventsWithAi({
      rawText: combinedText || null,
      imageDataUrl,
      semesterStartDate,
      sourceTag,
      teacherRoleHint,
      todayIso: bj.isoDate,
      llmConfig: {
        baseUrl: cloudCfg.baseUrl,
        apiKey: cloudCfg.apiKey,
        modelId: cloudCfg.modelId,
        fallbackModelId: cloudCfg.fallbackModelId,
      },
      qwenVisionConfig: allowServerVision && qwenApiKey
        ? { baseUrl: qwenBaseUrl, apiKey: qwenApiKey, modelId: "qwen3.8-max" }
        : null,
    });

    const existingRecords = (Array.isArray(existingRes.data) ? existingRes.data : []).map((r) => ({
      input_id: String(r.input_id),
      payload: (r.payload && typeof r.payload === "object" ? r.payload : {}) as Record<string, unknown>,
    }));
    const diff = diffMergeCalendarEvents(parsed.events, existingRecords);

    return json({
      ok: true,
      source_tag: sourceTag,
      detected_semester_start: parsed.detected_semester_start,
      ai_summary: parsed.ai_summary,
      model_used: parsed.model_used,
      diff,
      external_send: false,
    });
  }

  if (action === "commit_calendar_import") {
    const rawItems = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
    const autoCreateDeliverableTasks = body.auto_create_tasks !== false;
    const triggerPreDelivery = body.trigger_pre_delivery !== false;
    if (rawItems.length === 0) {
      throw new ApiError(400, "invalid_request", "没有可写入的行事历事项");
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let createdTasks = 0;
    const nowIso = new Date().toISOString();
    const touchedIds: string[] = [];

    for (const raw of rawItems.slice(0, 120)) {
      const act = String(raw.action || "");
      if (raw.selected === false || act === "skip_duplicate") {
        skipped += 1;
        continue;
      }
      const merged = raw.merged_payload && typeof raw.merged_payload === "object"
        ? (raw.merged_payload as Record<string, unknown>)
        : null;
      if (!merged || !merged.name || !merged.date) {
        skipped += 1;
        continue;
      }

      if (act === "update_existing" && typeof raw.matched_input_id === "string" && raw.matched_input_id.trim()) {
        const inputId = raw.matched_input_id.trim();
        const { error } = await context.adminDb
          .from("education_inputs")
          .update({
            payload: { ...merged, id: inputId },
            updated_at: nowIso,
          })
          .eq("workspace_id", context.workspaceId)
          .eq("input_id", inputId);
        if (!error) {
          updated += 1;
          touchedIds.push(inputId);
        }
      } else {
        const inputId = `cal-imp-${crypto.randomUUID().slice(0, 10)}`;
        const { error } = await context.adminDb.from("education_inputs").insert({
          workspace_id: context.workspaceId,
          input_id: inputId,
          input_kind: "calendar",
          revision: 1,
          payload: { ...merged, id: inputId },
          request_id: `req-${inputId}`,
          external_send: false,
        });
        if (!error) {
          created += 1;
          touchedIds.push(inputId);
        }
      }

      // Auto-create linked advance-delivery task for deliverable deadlines (deduped by title + due_date)
      if (autoCreateDeliverableTasks && merged.is_deliverable === true) {
        const taskTitle = `【提前交付】${String(merged.name).slice(0, 80)}`;
        const dueDate = String(merged.date).slice(0, 10);
        const { data: existingTask } = await context.adminDb
          .from("tasks")
          .select("task_id")
          .eq("workspace_id", context.workspaceId)
          .eq("due_date", dueDate)
          .eq("title", taskTitle)
          .is("deleted_at", null)
          .maybeSingle();

        if (!existingTask) {
          const leadDays = Number(merged.lead_time_days || 3);
          const hint = typeof merged.deliverable_artifact_hint === "string" ? merged.deliverable_artifact_hint : "";
          const taskId = `task-cal-${crypto.randomUUID().slice(0, 10)}`;
          const noteLines = [
            `来源：${String(merged.source_tag || "行事历导入")} · 建议提前 ${leadDays} 天交付`,
            hint ? `L4 自动预产初稿：${hint}` : "",
            typeof merged.notes === "string" && merged.notes ? `要求：${merged.notes}` : "",
          ].filter(Boolean);
          const { error: tErr } = await context.adminDb.from("tasks").insert({
            workspace_id: context.workspaceId,
            task_id: taskId,
            title: taskTitle,
            stage: "todo",
            due_date: dueDate,
            note: noteLines.join("\n").slice(0, 800),
            revision: 1,
            external_send: false,
            updated_at: nowIso,
          });
          if (!tErr) createdTasks += 1;
        }
      }
    }

    try {
      await context.adminDb.rpc("refresh_workspace_snapshot", {
        target_workspace: context.workspaceId,
      });
    } catch {
      // non-fatal
    }

    if (triggerPreDelivery && (created > 0 || updated > 0)) {
      scheduleBackground(
        runL4ProactiveScanForWorkspace(context.adminDb, context.workspaceId, {
          generatePrepDraft: true,
          sendPush: false,
          forceEvaluate: true,
        }).then(() => undefined).catch(() => undefined),
      );
    }

    return json({
      ok: true,
      created,
      updated,
      skipped,
      created_tasks: createdTasks,
      touched_ids: touchedIds,
      pre_delivery_triggered: triggerPreDelivery && (created > 0 || updated > 0),
      external_send: false,
    });
  }

  return null;
}
