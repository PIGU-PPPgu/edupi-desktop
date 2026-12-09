/**
 * M85-C: Domain route module — L5 Morning Ready Desk (Signals, Build, Deliverables, Alerts & Settings).
 * Extracted verbatim from edupi-mobile-chat/index.ts with zero HTTP/auth/CORS drift.
 */

import { ApiError, json, type requireWorkspaceAdmin } from "../_shared/http.ts";
import {
  applyL5AlertAction,
  applyL5DeliverableAction,
  applyL5SignalAction,
  buildAndProduceL5MorningDesk,
  convertL5SignalToTask,
  ingestL5Signals,
  saveL5DeskSettings,
  type L5DeliverableStatus,
  type L5SignalInput,
  type L5SourceKind,
} from "./l5-morning-desk.ts";
import { createWorkspaceScopedSignedUrl } from "./security-guards.ts";
import type { CloudLlmConfigLike } from "./l4-engine.ts";

type WorkspaceContext = Awaited<ReturnType<typeof requireWorkspaceAdmin>>;
type AdminDb = WorkspaceContext["adminDb"];

export interface L5DeskRouteDeps {
  text: (value: unknown, max?: number) => string | null;
  resolveCloudLlmConfig: (
    adminDb: AdminDb,
    workspaceId: string,
    userEmail?: string | null,
  ) => Promise<CloudLlmConfigLike | null>;
  scheduleBackground: (promise: Promise<void>) => void;
  sendExpoPushBestEffort: (
    adminDb: AdminDb,
    workspaceId: string,
    title: string,
    bodyText: string,
    data?: Record<string, unknown>,
  ) => Promise<unknown>;
}

export async function handleL5DeskPost(
  action: string | null,
  body: Record<string, unknown>,
  context: WorkspaceContext,
  deps: L5DeskRouteDeps,
): Promise<Response | null> {
  const { text, resolveCloudLlmConfig, scheduleBackground, sendExpoPushBestEffort } = deps;

  if (action === "l5_ingest_signals") {
    const rawSignals: L5SignalInput[] = [];
    if (Array.isArray(body.signals)) {
      for (const s of body.signals.slice(0, 40)) {
        if (s && typeof s === "object") {
          rawSignals.push(s as L5SignalInput);
        }
      }
    }
    const noticeText = typeof body.notice_text === "string" ? body.notice_text.trim().slice(0, 6000) : "";
    if (noticeText) {
      const firstLine = noticeText.split(/\r?\n/u).map((x) => x.trim()).find((x) => x.length >= 4) || noticeText.slice(0, 48);
      rawSignals.push({
        source_kind: (body.source_kind === "dingtalk" || body.source_kind === "desktop_folder" ? body.source_kind : "manual_clip"),
        title: text(body.title, 100) || firstLine.slice(0, 60),
        summary: noticeText.slice(0, 400),
        due_date: text(body.due_date, 16) || null,
        due_time: text(body.due_time, 10) || null,
        raw_context: { full_notice: noticeText },
      });
    }
    if (rawSignals.length === 0) {
      throw new ApiError(400, "invalid_request", "请提供 signals 数组或 notice_text 通知正文");
    }
    const markSrc = body.mark_source_synced === "dingtalk" || body.mark_source_synced === "desktop_folder" || body.mark_source_synced === "both"
      ? body.mark_source_synced
      : undefined;
    const ing = await ingestL5Signals({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      signals: rawSignals,
      markSourceSynced: markSrc,
    });
    // Optional immediate background production when requested
    if (body.auto_produce === true && ing.accepted > 0) {
      const cloudCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
      const qwenKey = Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "";
      const visionCfg = qwenKey && cloudCfg?.source === "server_default"
        ? {
            baseUrl: (Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() || "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1").replace(/\/+$/u, ""),
            apiKey: qwenKey,
            modelId: Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max",
          }
        : null;
      const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
      const signUrlFn = (storagePath: string): Promise<string | null> =>
        createWorkspaceScopedSignedUrl({
          adminClient: context.adminClient,
          workspaceId: context.workspaceId,
          storagePath,
          expiresInSeconds: 60 * 60 * 12,
          publicBase,
        });
      scheduleBackground(
        buildAndProduceL5MorningDesk({
          adminDb: context.adminDb,
          workspaceId: context.workspaceId,
          cloudCfg,
          visionCfg,
          signUrlFn,
          produceFiles: Boolean(cloudCfg),
          sendPush: false,
        }).then(() => undefined).catch((e) => console.warn("[l5_ingest_signals] bg produce failed:", e)),
      );
    }
    return json({ ok: true, ...ing, external_send: false });
  }

  if (action === "l5_run_morning_build") {
    const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
    const signUrlFn = (storagePath: string): Promise<string | null> =>
      createWorkspaceScopedSignedUrl({
        adminClient: context.adminClient,
        workspaceId: context.workspaceId,
        storagePath,
        expiresInSeconds: 60 * 60 * 12,
        publicBase,
      });
    const produceFiles = body.produce_files !== false;
    const cloudCfg = produceFiles
      ? await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email)
      : null;
    const qwenKey = Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "";
    const visionCfg = qwenKey && cloudCfg?.source === "server_default"
      ? {
          baseUrl: (Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() || "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1").replace(/\/+$/u, ""),
          apiKey: qwenKey,
          modelId: Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max",
        }
      : null;
    const maxFiles = typeof body.max_files === "number" ? Math.min(4, Math.max(1, Math.round(body.max_files))) : undefined;
    const out = await buildAndProduceL5MorningDesk({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      cloudCfg,
      visionCfg,
      signUrlFn,
      produceFiles,
      maxFilesOverride: maxFiles,
      forceRebuild: body.force_rebuild === true,
      sendPush: body.send_push === true,
      sendPushFn: (title, msgBody, data) =>
        sendExpoPushBestEffort(context.adminDb, context.workspaceId, title, msgBody, data),
    });
    return json({ ok: true, ...out, external_send: false });
  }

  if (action === "l5_deliverable_action") {
    const itemId = text(body.item_id, 120);
    const act = text(body.status_action ?? body.deliverable_action, 32) as L5DeliverableStatus | null;
    if (!itemId || !act || !["ready", "downloaded", "tweaking", "submitted", "skipped"].includes(act)) {
      throw new ApiError(400, "invalid_request", "缺少合法的 item_id 或 status_action");
    }
    const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
    const signUrlFn = (storagePath: string): Promise<string | null> =>
      createWorkspaceScopedSignedUrl({
        adminClient: context.adminClient,
        workspaceId: context.workspaceId,
        storagePath,
        expiresInSeconds: 60 * 60 * 12,
        publicBase,
      });
    const res = await applyL5DeliverableAction({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      itemId,
      action: act,
      briefDate: text(body.brief_date, 16) || undefined,
      signUrlFn,
    });
    if (!res.ok) {
      throw new ApiError(404, "not_found", "未找到对应今日成品条目");
    }
    return json({ ...res, external_send: false });
  }

  if (action === "l5_alert_action") {
    const rawKind = text(body.target_kind, 20) || "alert";
    const targetKind: "alert" | "timeline" = rawKind === "timeline" ? "timeline" : "alert";
    const targetId = text(body.target_id ?? body.alert_id ?? body.timeline_id, 160);
    if (!targetId) {
      throw new ApiError(400, "invalid_request", "缺少合法的提醒条目 ID");
    }
    const rawAct = text(body.status_action, 24) || "done";
    const statusAction: "done" | "dismissed" = rawAct === "dismissed" ? "dismissed" : "done";
    const res = await applyL5AlertAction({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      targetKind,
      targetId,
      signalId: text(body.signal_id, 120) || null,
      statusAction,
      briefDate: text(body.brief_date, 16) || undefined,
    });
    return json({ ...res, external_send: false });
  }

  if (action === "l5_signal_action") {
    const clearAllPending = body.clear_all_pending === true;
    const signalIds = Array.isArray(body.signal_ids)
      ? body.signal_ids.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 60)
      : text(body.signal_id, 120)
        ? [text(body.signal_id, 120)!]
        : [];
    if (!clearAllPending && signalIds.length === 0) {
      throw new ApiError(400, "invalid_request", "请指定要处理的提醒条目");
    }
    const rawSource = text(body.source_kind, 32);
    const validSources = new Set(["dingtalk", "timetable", "zhixue", "desktop_folder", "manual_clip"]);
    const sourceKind = rawSource && validSources.has(rawSource) ? (rawSource as L5SourceKind) : null;
    const rawAct = text(body.status_action, 24) || "done";
    const statusAction: "done" | "dismissed" = rawAct === "dismissed" ? "dismissed" : "done";
    const res = await applyL5SignalAction({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      signalIds,
      clearAllPending,
      sourceKind,
      statusAction,
      briefDate: text(body.brief_date, 16) || undefined,
    });
    return json({ ...res, external_send: false });
  }

  if (action === "l5_signal_to_task") {
    const title = text(body.title, 120);
    if (!title) {
      throw new ApiError(400, "missing_title", "请提供要转入待办的标题");
    }
    const res = await convertL5SignalToTask({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      signalId: text(body.signal_id, 120) || null,
      alertId: text(body.alert_id, 160) || null,
      title,
      dueDate: text(body.due_date, 16) || null,
      note: typeof body.note === "string" ? body.note.trim().slice(0, 400) : null,
      markDone: body.mark_done === true,
      briefDate: text(body.brief_date, 16) || undefined,
    });
    return json(res);
  }

  if (action === "l5_update_settings") {
    const saved = await saveL5DeskSettings(context.adminDb, context.workspaceId, {
      ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
      ...(typeof body.morning_push_time === "string" ? { morning_push_time: body.morning_push_time } : {}),
      ...(typeof body.preproduce_time === "string" ? { preproduce_time: body.preproduce_time } : {}),
      ...(typeof body.daily_max_files === "number" ? { daily_max_files: body.daily_max_files } : {}),
      ...(typeof body.strict_no_noise === "boolean" ? { strict_no_noise: body.strict_no_noise } : {}),
      ...(body.sources_enabled && typeof body.sources_enabled === "object"
        ? { sources_enabled: body.sources_enabled as Record<string, boolean> }
        : {}),
    });
    return json({ ok: true, settings: saved, external_send: false });
  }

  return null;
}
