/**
 * M86-C: Domain route module — Voice (TTS/ASR/Realtime), Attachment Parse, Material Signing,
 * Urgent Calls & Document Template Extraction/Management.
 * Extracted verbatim from edupi-mobile-chat/index.ts with zero HTTP/auth/CORS drift.
 */

import { ApiError, json, type requireWorkspaceAdmin } from "../_shared/http.ts";
import { authorizeAndConsumeVoiceCall, resolveWorkspaceQuotaPolicy } from "./crypto-quota.ts";
import {
  buildDocumentTemplateSkillId,
  buildDocumentTemplateSkillMarkdown,
  callDocStudio,
  DOC_TEMPLATE_CATEGORIES,
  inferDocTemplateCategoryFromText,
  normalizeDocTemplateCategory,
  normalizeDocumentTemplateSpec,
  type DocTemplateCategory,
  type DocumentTemplateSpec,
} from "./harness.ts";
import { getBeijingNowParts, type CloudLlmConfigLike } from "./l4-engine.ts";
import {
  createWorkspaceScopedSignedUrl,
  isSafeWorkspaceStorageKey,
} from "./security-guards.ts";
import {
  QWEN_VOICES,
  resolveQwenVoiceConfig,
  runQwenRealtimeAudio,
  synthesizeQwenTtsMp3,
  synthesizeWithOpenAiFast,
  transcribeCompressedWithQwenHttp,
  transcribeWithOpenAiFast,
} from "./voice.ts";

type WorkspaceContext = Awaited<ReturnType<typeof requireWorkspaceAdmin>>;
type AdminDb = WorkspaceContext["adminDb"];

export interface VoiceTemplatesRouteDeps {
  text: (value: unknown, max?: number) => string | null;
  longText: (value: unknown, max?: number) => string | null;
  getServerDefaultLlm: () => CloudLlmConfigLike | null;
  resolveCloudLlmConfig: (adminDb: AdminDb, workspaceId: string) => Promise<CloudLlmConfigLike | null>;
  scheduleBackground: (promise: Promise<void>) => void;
  dispatchUrgentCallPush: (
    adminDb: AdminDb,
    workspaceId: string,
    call: {
      call_id: string;
      caller_name: string;
      title: string;
      briefing: string;
      urgency: string;
      category: string;
      session_id: string | null;
      task_id: string | null;
    },
  ) => Promise<number>;
  ringScheduledUrgentCallById: (
    adminDb: AdminDb,
    workspaceId: string,
    callId: string,
  ) => Promise<{ claimed: boolean; pushed: number }>;
}

export async function handleVoiceTemplatesPost(
  action: string | null,
  body: Record<string, unknown>,
  context: WorkspaceContext,
  deps: VoiceTemplatesRouteDeps,
): Promise<Response | null> {
  const {
    text,
    longText,
    getServerDefaultLlm,
    resolveCloudLlmConfig,
    scheduleBackground,
    dispatchUrgentCallPush,
    ringScheduledUrgentCallById,
  } = deps;

  if (action === "voice_config") {
    const qcfg = resolveQwenVoiceConfig();
    return json({
      ok: true,
      configured: Boolean(qcfg),
      tts_model: qcfg?.ttsModel || null,
      realtime_model: qcfg?.realtimeModel || null,
      default_voice: qcfg?.ttsVoice || "longanqian",
      voices: QWEN_VOICES.map((v) => ({ id: v.id, label: v.label, desc: v.desc })),
      external_send: false,
    });
  }

  if (action === "voice_tts") {
    const authz = await authorizeAndConsumeVoiceCall({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userEmail: context.user.email,
      requestedKind: body.provider === "qwen" ? "qwen" : "openai",
      consumeQuota: true,
    });
    if (!authz.allowed) {
      throw new ApiError(402, authz.code || "voice_quota_exceeded", authz.error || "语音体验次数已用完");
    }
    const qcfgBase = resolveQwenVoiceConfig();
    const qcfg =
      authz.using_custom_key && authz.effective_kind === "qwen" && authz.custom_api_key && qcfgBase
        ? { ...qcfgBase, apiKey: authz.custom_api_key }
        : authz.allow_server_fallback
          ? qcfgBase
          : null;
    const rawText = longText(body.text, 4_000)?.trim() || "";
    if (!rawText) throw new ApiError(400, "invalid_request", "缺少朗读文本");
    const voice = typeof body.voice === "string" ? body.voice.trim() : undefined;
    const rate = typeof body.rate === "number" ? body.rate : undefined;
    const skipRewrite = body.skip_rewrite === true;
    const preferQwen = body.provider === "qwen" || (authz.using_custom_key && authz.effective_kind === "qwen");
    const canTryOpenAi =
      authz.allow_server_fallback || (authz.using_custom_key && authz.effective_kind === "openai" && Boolean(authz.custom_api_key));
    try {
      if (!preferQwen && canTryOpenAi) {
        try {
          const fast = await synthesizeWithOpenAiFast(rawText, {
            voice,
            skipRewrite,
            apiKeyOverride: authz.using_custom_key && authz.effective_kind === "openai" ? authz.custom_api_key : null,
            allowServerFallback: authz.allow_server_fallback,
          });
          if (fast) {
            return json({ ok: true, ...fast, external_send: false });
          }
        } catch (oaiErr) {
          if (!qcfg) throw oaiErr;
          // Fall back cleanly to Alibaba Cloud Qwen TTS only when authorized (own Qwen key or server trial/owner)
        }
      }
      if (!qcfg) {
        throw new ApiError(
          authz.using_custom_key ? 402 : 503,
          authz.using_custom_key ? "byok_voice_provider_mismatch" : "voice_not_configured",
          authz.using_custom_key ? "请检查您的语音 API Key 或补填阿里云通义语音 Key" : "尚未配置云端语音合成服务",
        );
      }
      const result = await synthesizeQwenTtsMp3(qcfg, rawText, {
        voice,
        rate,
        skipRewrite,
      });
      return json({ ok: true, ...result, external_send: false });
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(502, "voice_tts_failed", err instanceof Error ? err.message : "语音合成失败");
    }
  }

  if (action === "voice_asr") {
    const audioBase64 = typeof body.audio_base64 === "string" ? body.audio_base64 : "";
    if (!audioBase64 || audioBase64.length < 100) {
      throw new ApiError(400, "invalid_request", "录音内容为空");
    }
    const authz = await authorizeAndConsumeVoiceCall({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userEmail: context.user.email,
      consumeQuota: true,
    });
    if (!authz.allowed) {
      throw new ApiError(402, authz.code || "voice_quota_exceeded", authz.error || "语音体验次数已用完");
    }
    const qcfgBase = resolveQwenVoiceConfig();
    const qcfg =
      authz.using_custom_key && authz.effective_kind === "qwen" && authz.custom_api_key && qcfgBase
        ? { ...qcfgBase, apiKey: authz.custom_api_key }
        : authz.allow_server_fallback
          ? qcfgBase
          : null;
    const canTryOpenAi =
      authz.allow_server_fallback || (authz.using_custom_key && authz.effective_kind === "openai" && Boolean(authz.custom_api_key));
    const canTryQwen =
      authz.allow_server_fallback || (authz.using_custom_key && authz.effective_kind === "qwen" && Boolean(authz.custom_api_key));
    try {
      if (canTryOpenAi && !(authz.using_custom_key && authz.effective_kind === "qwen")) {
        try {
          const fast = await transcribeWithOpenAiFast(
            audioBase64,
            authz.using_custom_key && authz.effective_kind === "openai" ? authz.custom_api_key : null,
            { allowServerFallback: authz.allow_server_fallback },
          );
          if (fast) {
            return json({
              ok: true,
              transcript: fast.transcript,
              model: fast.model,
              audio_stats: fast.audio_stats,
              external_send: false,
            });
          }
        } catch (oaiErr) {
          if (!canTryQwen) throw oaiErr;
          // Fall back cleanly to Alibaba Cloud Qwen HTTP ASR only when authorized
        }
      }
      if (canTryQwen) {
        // Reliable HTTP ASR fallback (qwen3-asr-flash, supports WAV/M4A & CN_VOICE_PROXY_URL)
        try {
          const httpAsr = await transcribeCompressedWithQwenHttp(
            audioBase64,
            authz.using_custom_key && authz.effective_kind === "qwen" ? authz.custom_api_key : null,
            { allowServerFallback: authz.allow_server_fallback },
          );
          if (httpAsr && (httpAsr.transcript || httpAsr.model.includes("@relay"))) {
            return json({
              ok: true,
              transcript: httpAsr.transcript,
              model: httpAsr.model,
              external_send: false,
            });
          }
        } catch {
          // Fall back to Qwen Realtime WebSocket ASR
        }
      }
      if (!qcfg) {
        throw new ApiError(
          authz.using_custom_key ? 402 : 503,
          authz.using_custom_key ? "byok_voice_provider_mismatch" : "voice_not_configured",
          authz.using_custom_key ? "语音识别失败，请检查您填写的语音 API Key" : "尚未配置云端语音识别服务",
        );
      }
      const result = await runQwenRealtimeAudio(qcfg, {
        mode: "asr_only",
        audioBase64,
      });
      return json({
        ok: true,
        transcript: result.user_transcript,
        model: result.model,
        ...(result.audio_stats ? { audio_stats: result.audio_stats } : {}),
        external_send: false,
      });
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(502, "voice_asr_failed", err instanceof Error ? err.message : "语音识别失败");
    }
  }

  if (action === "voice_realtime_turn") {
    const authz = await authorizeAndConsumeVoiceCall({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userEmail: context.user.email,
      requestedKind: "qwen",
      consumeQuota: true,
    });
    if (!authz.allowed) {
      throw new ApiError(402, authz.code || "voice_quota_exceeded", authz.error || "语音体验次数已用完");
    }
    const qcfgBase = resolveQwenVoiceConfig();
    const qcfg =
      authz.using_custom_key && authz.effective_kind === "qwen" && authz.custom_api_key && qcfgBase
        ? { ...qcfgBase, apiKey: authz.custom_api_key }
        : authz.allow_server_fallback
          ? qcfgBase
          : null;
    if (!qcfg) {
      throw new ApiError(
        authz.using_custom_key ? 402 : 503,
        authz.using_custom_key ? "byok_voice_provider_mismatch" : "voice_not_configured",
        authz.using_custom_key ? "阿里云实时语音需在「模型与密钥」中填写阿里云通义 API Key" : "尚未配置阿里云实时语音模型",
      );
    }
    const audioBase64 = typeof body.audio_base64 === "string" ? body.audio_base64 : null;
    const textInput = typeof body.text === "string" ? body.text.trim().slice(0, 1000) : null;
    const voice = typeof body.voice === "string" ? body.voice.trim() : undefined;
    const sessionId = typeof body.session_id === "string" && body.session_id.trim() ? body.session_id.trim() : null;
    const history = Array.isArray(body.history)
      ? (body.history as Array<{ role?: string; text?: string }>)
          .filter((h) => h && typeof h.text === "string" && h.text.trim())
          .map((h) => ({
            role: (h.role === "assistant" ? "assistant" : "user") as "user" | "assistant",
            text: String(h.text).trim(),
          }))
      : [];

    // Pull compact live teacher briefing so Realtime mode knows today's real context
    const bj = getBeijingNowParts();
    const [tasksRes, inputsRes] = await Promise.all([
      context.adminDb
        .from("tasks")
        .select("title,due_date,stage")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .neq("stage", "done")
        .order("due_date", { ascending: true })
        .limit(5),
      context.adminDb
        .from("education_inputs")
        .select("input_kind,payload")
        .eq("workspace_id", context.workspaceId)
        .in("input_kind", ["timetable", "calendar"])
        .is("deleted_at", null)
        .limit(40),
    ]);
    const todaySlots = (Array.isArray(inputsRes.data) ? inputsRes.data : [])
      .filter((i) => i.input_kind === "timetable" && Number((i.payload as Record<string, unknown>)?.day_of_week) === bj.weekday)
      .map((i) => {
        const p = (i.payload || {}) as Record<string, unknown>;
        return `第${p.period}节 ${p.subject || ""}${p.class_name ? `(${p.class_name})` : ""}`;
      });
    const upcomingCals = (Array.isArray(inputsRes.data) ? inputsRes.data : [])
      .filter((i) => i.input_kind === "calendar" && String((i.payload as Record<string, unknown>)?.date || "") >= bj.isoDate)
      .sort((a, b) => String((a.payload as Record<string, unknown>)?.date || "").localeCompare(String((b.payload as Record<string, unknown>)?.date || "")))
      .slice(0, 4)
      .map((i) => {
        const p = (i.payload || {}) as Record<string, unknown>;
        return `${String(p.date || "").slice(5)} ${String(p.name || "")}`;
      });
    const openTasks = (Array.isArray(tasksRes.data) ? tasksRes.data : []).map(
      (t) => `${String(t.title || "")}${t.due_date ? `(截止${String(t.due_date).slice(5)})` : ""}`,
    );

    const instructions = [
      `你是 EduPi 教师随身语音搭档「小派」。当前北京时间 ${bj.isoDate} 周${bj.weekday} ${String(bj.hour).padStart(2, "0")}:${String(bj.minute).padStart(2, "0")}。`,
      `【今日课表】${todaySlots.join("、") || "今日暂无登记课节"}`,
      `【近期校历】${upcomingCals.join("；") || "暂无"}`,
      `【进行中任务】${openTasks.join("；") || "暂无"}`,
      `说话原则：像熟同事打电话，先给答案再说 1 句行动，严格控制在 15–45 字，绝不寒暄客套、绝不念 Markdown 符号或技术词；需要写档案/发通知时提醒转深度通话处理。`,
    ].join("\n");

    let result;
    try {
      result = await runQwenRealtimeAudio(qcfg, {
        mode: "speech_to_speech",
        audioBase64,
        textInput,
        voice,
        instructions,
        history,
      });
    } catch (err) {
      throw new ApiError(
        502,
        "voice_realtime_failed",
        err instanceof Error ? err.message : "实时语音响应失败",
      );
    }

    // Persist voice conversation turn into active chat session if provided
    if (sessionId && (result.user_transcript || result.assistant_text)) {
      const nowIso = new Date().toISOString();
      const rows = [];
      if (result.user_transcript) {
        rows.push({
          workspace_id: context.workspaceId,
          session_id: sessionId,
          message_id: `voice-u-${crypto.randomUUID().slice(0, 12)}`,
          role: "user",
          content: `📞 ${result.user_transcript}`,
          status: "completed",
          runner_kind: "cloud",
          runner_id: "qwen-realtime",
          created_at: nowIso,
          updated_at: nowIso,
        });
      }
      if (result.assistant_text) {
        rows.push({
          workspace_id: context.workspaceId,
          session_id: sessionId,
          message_id: `voice-a-${crypto.randomUUID().slice(0, 12)}`,
          role: "assistant",
          content: result.assistant_text,
          status: "completed",
          runner_kind: "cloud",
          runner_id: "qwen-realtime",
          created_at: new Date(Date.now() + 5).toISOString(),
          updated_at: new Date(Date.now() + 5).toISOString(),
        });
      }
      if (rows.length > 0) {
        await context.adminDb.from("chat_messages").insert(rows);
        await context.adminDb
          .from("chat_sessions")
          .update({
            last_message_preview: (result.assistant_text || result.user_transcript).slice(0, 120),
            updated_at: nowIso,
          })
          .eq("workspace_id", context.workspaceId)
          .eq("session_id", sessionId);
      }
    }

    return json({ ok: true, ...result, external_send: false });
  }

  if (action === "parse_attachment") {
    const fileName = text(body.file_name, 180) || "document";
    const contentBase64 = typeof body.content_base64 === "string" ? body.content_base64.trim() : "";
    if (!contentBase64 || contentBase64.length > 16 * 1024 * 1024) {
      throw new ApiError(400, "invalid_request", "附件内容为空或超过 12MB 限制");
    }
    const studioBase = (Deno.env.get("EDUPI_DOC_STUDIO_URL")?.trim() || "http://172.18.0.1:18766").replace(/\/+$/u, "");
    const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
    const resp = await fetch(`${studioBase}/parse/document`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EduPi-Service-Key": svcKey,
      },
      body: JSON.stringify({
        workspace_id: context.workspaceId,
        file_name: fileName,
        content_base64: contentBase64,
      }),
      signal: AbortSignal.timeout(25_000),
    });
    const parsed = await resp.json().catch(() => ({ ok: false, error: "文档解析服务响应异常" }));
    if (!resp.ok || parsed.ok === false) {
      throw new ApiError(502, "parse_failed", String(parsed.error || "文档解析失败"));
    }
    return json({ ...parsed, external_send: false });
  }

  if (action === "sign_material_file") {
    const storagePath = text(body.storage_path, 400);
    if (!storagePath || !isSafeWorkspaceStorageKey(context.workspaceId, storagePath)) {
      throw new ApiError(400, "invalid_request", "无效的文件存储路径");
    }
    const publicBase = (Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() || "https://edupi.intelliclass.online").replace(/\/+$/u, "");
    const signedUrl = await createWorkspaceScopedSignedUrl({
      adminClient: context.adminClient,
      workspaceId: context.workspaceId,
      storagePath,
      expiresInSeconds: 60 * 60 * 24,
      publicBase,
    });
    if (!signedUrl) {
      throw new ApiError(503, "storage_unavailable", "文件下载链接签发失败");
    }
    return json({ ok: true, signed_url: signedUrl, storage_path: storagePath, external_send: false });
  }

  if (action === "trigger_urgent_call") {
    const title = text(body.title, 80) || "紧急事项来电";
    const briefing =
      longText(body.briefing, 800)?.trim() ||
      "老师您好，小派有一条紧急教学事项需要立刻和您语音确认，请问您现在方便处理吗？";
    const callerName = text(body.caller_name, 48) || "小派 · 紧急来电";
    const urgency =
      body.urgency === "critical" || body.urgency === "high" || body.urgency === "urgent"
        ? body.urgency
        : "urgent";
    const validCats = new Set(["safety", "class_soon", "deadline", "zhixue_alert", "artifact_ready", "manual"]);
    const category =
      typeof body.category === "string" && validCats.has(body.category)
        ? body.category
        : "manual";
    const sessionIdVal = text(body.session_id, 160) || null;
    const taskIdVal = text(body.task_id, 160) || null;
    const dedupeKey = text(body.dedupe_key, 120) || null;

    if (dedupeKey) {
      const { data: dupRow } = await context.adminDb
        .from("urgent_calls")
        .select("*")
        .eq("workspace_id", context.workspaceId)
        .eq("dedupe_key", dedupeKey)
        .in("status", ["scheduled", "ringing", "snoozed"])
        .maybeSingle();
      if (dupRow) {
        return json({
          ok: true,
          deduplicated: true,
          call: dupRow,
          pushed_devices: 0,
          external_send: false,
        });
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let scheduledMs = nowMs;
    if (typeof body.scheduled_for === "string" && body.scheduled_for.trim()) {
      const parsed = Date.parse(body.scheduled_for.trim());
      if (Number.isFinite(parsed)) scheduledMs = parsed;
    } else if (typeof body.delay_seconds === "number" && Number.isFinite(body.delay_seconds)) {
      const clampedSec = Math.max(0, Math.min(86400 * 14, Math.round(body.delay_seconds)));
      scheduledMs = nowMs + clampedSec * 1000;
    }
    const delayMs = Math.max(0, scheduledMs - nowMs);
    const isImmediate = delayMs <= 1_500;
    const callId = `call-${crypto.randomUUID().slice(0, 12)}`;
    const scheduledForIso = new Date(scheduledMs).toISOString();

    const { data: inserted, error } = await context.adminDb
      .from("urgent_calls")
      .insert({
        call_id: callId,
        workspace_id: context.workspaceId,
        created_by: context.user.id,
        urgency,
        category,
        caller_name: callerName,
        title,
        briefing,
        session_id: sessionIdVal,
        task_id: taskIdVal,
        dedupe_key: dedupeKey,
        status: isImmediate ? "ringing" : "scheduled",
        scheduled_for: scheduledForIso,
        ring_started_at: isImmediate ? nowIso : null,
        pushed_at: isImmediate ? nowIso : null,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("*")
      .single();
    if (error || !inserted) {
      throw new ApiError(503, "urgent_call_create_failed", error?.message || "发起紧急来电失败");
    }

    let pushedDevices = 0;
    if (isImmediate) {
      pushedDevices = await dispatchUrgentCallPush(context.adminDb, context.workspaceId, {
        call_id: callId,
        caller_name: callerName,
        title,
        briefing,
        urgency,
        category,
        session_id: sessionIdVal,
        task_id: taskIdVal,
      });
    } else if (delayMs <= 25_000) {
      // Exact short timer (e.g. 5-second Lock Screen test!) with atomic guard against cron duplicate firing
      scheduleBackground(
        (async () => {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          await ringScheduledUrgentCallById(context.adminDb, context.workspaceId, callId);
        })(),
      );
    }

    return json({
      ok: true,
      deduplicated: false,
      call: inserted,
      pushed_devices: pushedDevices,
      external_send: false,
    });
  }

  if (action === "respond_urgent_call") {
    const callId = text(body.call_id, 120);
    const decision =
      body.decision === "answer" ||
      body.decision === "decline" ||
      body.decision === "snooze" ||
      body.decision === "cancel" ||
      body.decision === "miss"
        ? body.decision
        : null;
    if (!callId || !decision) {
      throw new ApiError(400, "invalid_request", "缺少 call_id 或无效的 decision");
    }
    const nowIso = new Date().toISOString();
    let patch: Record<string, unknown> = { updated_at: nowIso };
    if (decision === "answer") {
      patch = { status: "answered", answered_at: nowIso, updated_at: nowIso };
    } else if (decision === "decline") {
      patch = { status: "declined", ended_at: nowIso, updated_at: nowIso };
    } else if (decision === "cancel") {
      patch = { status: "cancelled", ended_at: nowIso, updated_at: nowIso };
    } else if (decision === "miss") {
      patch = { status: "missed", ended_at: nowIso, updated_at: nowIso };
    } else if (decision === "snooze") {
      const snoozeMin =
        typeof body.snooze_minutes === "number" && Number.isFinite(body.snooze_minutes)
          ? Math.max(1, Math.min(240, Math.round(body.snooze_minutes)))
          : 10;
      const nextIso = new Date(Date.now() + snoozeMin * 60_000).toISOString();
      patch = {
        status: "snoozed",
        snoozed_until: nextIso,
        scheduled_for: nextIso,
        pushed_at: null,
        updated_at: nowIso,
      };
    }

    const { data: updated, error } = await context.adminDb
      .from("urgent_calls")
      .update(patch)
      .eq("workspace_id", context.workspaceId)
      .eq("call_id", callId)
      .select("*")
      .maybeSingle();
    if (error) {
      throw new ApiError(503, "urgent_call_update_failed", error.message);
    }
    if (!updated) {
      throw new ApiError(404, "not_found", "未找到该来电记录");
    }
    return json({ ok: true, call: updated, external_send: false });
  }

  if (action === "test_apns_config") {
    const keyId = Deno.env.get("APNS_KEY_ID")?.trim() || null;
    const hasP8 = Boolean(Deno.env.get("APNS_KEY_P8")?.includes("PRIVATE KEY"));
    const teamId = Deno.env.get("APNS_TEAM_ID")?.trim() || "BY3XZG2839";
    const bundleId = Deno.env.get("APNS_BUNDLE_ID")?.trim() || "com.abcwyc.edupi";
    const { data: tokRows } = await context.adminDb
      .from("mobile_push_tokens")
      .select("token_type,platform,enabled,updated_at")
      .eq("workspace_id", context.workspaceId)
      .eq("enabled", true);
    const tokens = Array.isArray(tokRows) ? tokRows : [];
    return json({
      ok: true,
      configured: Boolean(keyId && hasP8),
      key_id: keyId,
      team_id: teamId,
      bundle_id: bundleId,
      registered_tokens: tokens.length,
      apns_tokens: tokens.filter((t) => t.token_type === "apns").length,
      external_send: false,
    });
  }

  if (action === "doc_template_save") {
    const name = text(body.name, 80);
    if (!name) {
      throw new ApiError(400, "invalid_request", "缺少模板名称");
    }
    const category: DocTemplateCategory = normalizeDocTemplateCategory(body.category ?? body.template_category);
    const description = text(body.description, 320) || "";
    const spec: DocumentTemplateSpec = normalizeDocumentTemplateSpec(body.template_spec ?? body.template_spec_json);
    const customRules = typeof body.custom_rules === "string" ? body.custom_rules.trim().slice(0, 6000) : "";
    const rawMd = typeof body.content === "string" ? body.content.trim().slice(0, 24_000) : "";
    const content = rawMd.length >= 40
      ? rawMd
      : buildDocumentTemplateSkillMarkdown({ name, category, description, spec, customRules });

    const reqSkillId = text(body.skill_id, 120) || "";
    if (reqSkillId.startsWith("builtin-") || reqSkillId.startsWith("std-")) {
      throw new ApiError(400, "reserved_skill_id", "不可覆盖系统内置技能或课堂评价标准，请使用独立的文档模板 ID");
    }
    const safeSkillId = reqSkillId && reqSkillId.startsWith("tpl-")
      ? reqSkillId
      : buildDocumentTemplateSkillId(name);
    const isDefault = body.is_default_template === true;
    const enabled = isDefault ? true : body.enabled !== false;
    const sourceStoragePath = text(body.source_storage_path, 300) || "";
    if (sourceStoragePath && !isSafeWorkspaceStorageKey(context.workspaceId, sourceStoragePath)) {
      throw new ApiError(400, "invalid_request", "无效的模板源文件路径");
    }

    if (isDefault) {
      await context.adminDb
        .from("workspace_skills")
        .update({ is_default_template: false, updated_at: new Date().toISOString() })
        .eq("workspace_id", context.workspaceId)
        .eq("skill_kind", "document_template")
        .eq("template_category", category)
        .neq("skill_id", safeSkillId);
    }

    const { data: saved, error: saveErr } = await context.adminDb
      .from("workspace_skills")
      .upsert(
        {
          workspace_id: context.workspaceId,
          skill_id: safeSkillId,
          name,
          description: description || `${DOC_TEMPLATE_CATEGORIES.find((c) => c.id === category)?.label || "文档"}专属排版模板`,
          content,
          source: "custom",
          enabled,
          skill_kind: "document_template",
          apply_to_classroom: false,
          rubric_json: {},
          template_category: category,
          is_default_template: isDefault,
          template_spec_json: spec,
          source_storage_path: sourceStoragePath,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,skill_id" },
      )
      .select(
        "skill_id, name, description, content, source, enabled, skill_kind, template_category, is_default_template, template_spec_json, source_storage_path, updated_at",
      )
      .single();

    if (saveErr) {
      throw new ApiError(500, "db_error", `保存文档模板失败：${saveErr.message}`);
    }
    return json({ ok: true, template: saved, external_send: false });
  }

  if (action === "doc_template_toggle") {
    const skillId = text(body.skill_id, 120);
    if (!skillId) {
      throw new ApiError(400, "invalid_request", "缺少 skill_id");
    }
    const { data: existing, error: exErr } = await context.adminDb
      .from("workspace_skills")
      .select("skill_id, template_category, enabled, is_default_template")
      .eq("workspace_id", context.workspaceId)
      .eq("skill_id", skillId)
      .eq("skill_kind", "document_template")
      .maybeSingle();
    if (exErr) {
      throw new ApiError(500, "db_error", `读取模板失败：${exErr.message}`);
    }
    if (!existing) {
      throw new ApiError(404, "not_found", "未找到对应的文档模板");
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.enabled === "boolean") {
      patch.enabled = body.enabled;
      if (!body.enabled) {
        patch.is_default_template = false;
      }
    }
    if (typeof body.is_default_template === "boolean") {
      patch.is_default_template = body.is_default_template;
      if (body.is_default_template) {
        patch.enabled = true;
        await context.adminDb
          .from("workspace_skills")
          .update({ is_default_template: false, updated_at: new Date().toISOString() })
          .eq("workspace_id", context.workspaceId)
          .eq("skill_kind", "document_template")
          .eq("template_category", existing.template_category)
          .neq("skill_id", skillId);
      }
    }

    const { data: updated, error: updErr } = await context.adminDb
      .from("workspace_skills")
      .update(patch)
      .eq("workspace_id", context.workspaceId)
      .eq("skill_id", skillId)
      .eq("skill_kind", "document_template")
      .select(
        "skill_id, name, description, content, enabled, skill_kind, template_category, is_default_template, template_spec_json, source_storage_path, updated_at",
      )
      .single();
    if (updErr) {
      throw new ApiError(500, "db_error", `更新模板状态失败：${updErr.message}`);
    }
    return json({ ok: true, template: updated, external_send: false });
  }

  if (action === "doc_template_delete") {
    const skillId = text(body.skill_id, 120);
    if (!skillId) {
      throw new ApiError(400, "invalid_request", "缺少 skill_id");
    }
    const { error: delErr } = await context.adminDb
      .from("workspace_skills")
      .delete()
      .eq("workspace_id", context.workspaceId)
      .eq("skill_id", skillId)
      .eq("skill_kind", "document_template");
    if (delErr) {
      throw new ApiError(500, "db_error", `删除文档模板失败：${delErr.message}`);
    }
    return json({ ok: true, deleted: true, skill_id: skillId, external_send: false });
  }

  if (action === "doc_template_extract") {
    const rawFileB64 = typeof body.file_base64 === "string"
      ? body.file_base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "")
      : "";
    const fileName = text(body.file_name, 160) || "模板原件.docx";
    const hintName = text(body.name, 80) || "";
    const hintCat = body.category ? normalizeDocTemplateCategory(body.category) : null;
    let rawText = typeof body.raw_text === "string" ? body.raw_text.trim().slice(0, 14_000) : "";
    let imageDataUrl = typeof body.image_base64 === "string" && body.image_base64.trim().length > 32
      ? (body.image_base64.trim().startsWith("data:")
          ? body.image_base64.trim()
          : `data:image/jpeg;base64,${body.image_base64.replace(/\s+/g, "")}`)
      : "";
    const lower = fileName.toLowerCase();

    if (!rawFileB64 && !rawText && !imageDataUrl && !body.storage_path) {
      throw new ApiError(400, "invalid_request", "请上传 .docx/.pdf/图片文件，或粘贴一段模板要求/样稿文本");
    }
    if (rawFileB64.length > 16 * 1024 * 1024) {
      throw new ApiError(413, "file_too_large", "文件体积超过 10MB 上限，请压缩后上传");
    }
    if (lower.endsWith(".doc")) {
      throw new ApiError(400, "unsupported_legacy_doc", "暂不支持旧版 .doc 格式，请先在 Word/WPS 中另存为 .docx 再上传");
    }

    let docxMetrics: Record<string, unknown> | null = null;
    let sourceStoragePath = typeof body.storage_path === "string" ? body.storage_path.trim() : "";
    if (sourceStoragePath && !isSafeWorkspaceStorageKey(context.workspaceId, sourceStoragePath)) {
      throw new ApiError(400, "invalid_request", "无效的模板源文件路径");
    }

    // 1. Direct OOXML structural analysis for .docx (100% real margins/fonts/blank-runs/outline!)
    if (lower.endsWith(".docx") && (rawFileB64.length > 16 || sourceStoragePath)) {
      const analyzed = await callDocStudio(
        "/analyze/docx-template",
        {
          workspace_id: context.workspaceId,
          file_name: fileName,
          ...(rawFileB64 ? { content_base64: rawFileB64 } : { storage_path: sourceStoragePath }),
        },
        25_000,
      );
      if (analyzed.ok === false) {
        throw new ApiError(400, "docx_analyze_failed", String(analyzed.error || "解析 .docx 模板失败"));
      }
      docxMetrics = analyzed;
      if (typeof analyzed.source_storage_path === "string" && analyzed.source_storage_path) {
        sourceStoragePath = analyzed.source_storage_path;
      }
      if (!rawText && typeof analyzed.sample_excerpt === "string") {
        rawText = analyzed.sample_excerpt;
      }
    } else if (rawFileB64.length > 16) {
      if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".webp")) {
        const mime = lower.endsWith(".png") ? "image/png" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg";
        imageDataUrl = `data:${mime};base64,${rawFileB64}`;
      } else {
        const parsed = await callDocStudio(
          "/parse/document",
          {
            workspace_id: context.workspaceId,
            content_base64: rawFileB64,
            file_name: fileName,
          },
          25_000,
        );
        if (parsed.ok !== false) {
          rawText = String(parsed.extracted_text || parsed.text || parsed.content || "").trim().slice(0, 12_000);
          if (typeof parsed.source_storage_path === "string" && parsed.source_storage_path) {
            sourceStoragePath = parsed.source_storage_path;
          }
        }
      }
    }

    // 2. Build deterministic baseline spec from OOXML analysis (or text heuristic)
    const baseSpecRaw =
      docxMetrics?.recommended_template_spec && typeof docxMetrics.recommended_template_spec === "object"
        ? (docxMetrics.recommended_template_spec as Record<string, unknown>)
        : {};
    let spec: DocumentTemplateSpec = normalizeDocumentTemplateSpec({
      ...baseSpecRaw,
      outline_headings: Array.isArray(docxMetrics?.outline_headings) ? docxMetrics.outline_headings : undefined,
      source_file_name: fileName,
    });
    let resolvedCategory: DocTemplateCategory =
      hintCat ||
      (typeof docxMetrics?.suggested_category === "string"
        ? normalizeDocTemplateCategory(docxMetrics.suggested_category)
        : inferDocTemplateCategoryFromText(hintName || fileName, rawText));
    let resolvedName =
      hintName ||
      fileName.replace(/\.[^.]+$/u, "").replace(/[_-]+/gu, " ").trim().slice(0, 60) ||
      `${DOC_TEMPLATE_CATEGORIES.find((c) => c.id === resolvedCategory)?.shortLabel || "文档"}模板`;
    let resolvedDesc = docxMetrics
      ? `由原件「${fileName}」自动提炼：${spec.color_mode === "bw_print" ? "纯黑白印刷" : "彩色排版"}，${spec.font_east_asia} ${spec.body_size_pt}pt，${spec.no_essay_underlines !== false ? "纯空行留白无横线" : "保留横线"}。`
      : `基于${imageDataUrl ? "模板截图" : "样稿文本"}提炼的专属排版模板。`;
    let customRules = "";

    // 3. Optional fast LLM polish for template name, description, outline & writing habits (non-blocking fallback for .docx!)
    const quota = await resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId, context.user.email);
    const primaryCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    const fallbackCfg = quota.allow_server_default_llm ? getServerDefaultLlm() : null;
    const llmCfg = primaryCfg || fallbackCfg;
    if (llmCfg && (rawText || imageDataUrl)) {
      try {
        const promptText = `请根据老师提供的教学文档样本，提炼可复用的 Word 文档模板配置，输出严格 JSON（不要 markdown 代码块）：
{
  "name": "简洁易懂的模板名（≤20字）",
  "category": "study_guide | homework | exam | lesson_plan | research | notice",
  "description": "1句话说明适用场景与最核心的版式习惯（≤70字）",
  "outline_headings": ["章节或模块1", "章节或模块2"],
  "custom_rules": "3-5条简短中文写作与排版习惯（如题量分布、难度梯度、留白与命名规范）",
  "calc_blank_lines": 5,
  "essay_blank_lines": 6,
  "challenge_blank_lines": 10
}
注意：若样本为真实中学数学学案/作业/试卷，默认纯黑白印刷、解答题纯空行不画横线、不自动加「解：」。
${docxMetrics ? `【实测 OOXML 参数】页边距=${JSON.stringify(docxMetrics.margins_cm)} 字体=${docxMetrics.font_east_asia} ${docxMetrics.body_size_pt}pt 留白空行段=${JSON.stringify(docxMetrics.blank_runs)} 独立横线数=${docxMetrics.standalone_underline_lines} 识别大纲=${JSON.stringify(docxMetrics.outline_headings)}` : ""}
${rawText ? `【样本文本节选】\n${rawText.slice(0, 3200)}` : ""}`;

        const userContent = imageDataUrl && !rawText
          ? [
              { type: "text", text: promptText },
              { type: "image_url", image_url: { url: imageDataUrl } },
            ]
          : promptText;
        const llmResp = await fetch(`${llmCfg.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${llmCfg.apiKey}`,
          },
          body: JSON.stringify({
            model: llmCfg.modelId,
            temperature: 0.15,
            max_tokens: 1200,
            messages: [
              { role: "system", content: "你只输出严格合法的 JSON 对象，不要输出任何额外文字。" },
              { role: "user", content: userContent },
            ],
          }),
          signal: AbortSignal.timeout(22_000),
        });
        if (llmResp.ok) {
          const j = (await llmResp.json()) as { choices?: Array<{ message?: { content?: string } }> };
          let txtOut = String(j?.choices?.[0]?.message?.content || "").trim();
          txtOut = txtOut.replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
          const sIdx = txtOut.indexOf("{");
          const eIdx = txtOut.lastIndexOf("}");
          if (sIdx >= 0 && eIdx > sIdx) {
            const parsed = JSON.parse(txtOut.slice(sIdx, eIdx + 1)) as Record<string, unknown>;
            if (!hintName && typeof parsed.name === "string" && parsed.name.trim()) {
              resolvedName = parsed.name.trim().slice(0, 60);
            }
            if (!hintCat && typeof parsed.category === "string") {
              resolvedCategory = normalizeDocTemplateCategory(parsed.category);
            }
            if (typeof parsed.description === "string" && parsed.description.trim()) {
              resolvedDesc = parsed.description.trim().slice(0, 200);
            }
            if (typeof parsed.custom_rules === "string" && parsed.custom_rules.trim()) {
              customRules = parsed.custom_rules.trim().slice(0, 2000);
            }
            if (Array.isArray(parsed.outline_headings) && parsed.outline_headings.length > 0 && (!spec.outline_headings || spec.outline_headings.length === 0)) {
              spec.outline_headings = parsed.outline_headings.map((x) => String(x || "").trim().slice(0, 80)).filter(Boolean).slice(0, 18);
            }
            if (!docxMetrics) {
              spec = normalizeDocumentTemplateSpec({
                ...spec,
                ...(parsed.calc_blank_lines !== undefined ? { calc_blank_lines: parsed.calc_blank_lines } : {}),
                ...(parsed.essay_blank_lines !== undefined ? { essay_blank_lines: parsed.essay_blank_lines } : {}),
                ...(parsed.challenge_blank_lines !== undefined ? { challenge_blank_lines: parsed.challenge_blank_lines } : {}),
              });
            }
          }
        }
      } catch (llmErr) {
        console.warn("[doc_template_extract] optional LLM polish skipped:", llmErr);
      }
    }

    const suggestedSkillId = buildDocumentTemplateSkillId(resolvedName);
    const skillMarkdown = buildDocumentTemplateSkillMarkdown({
      name: resolvedName,
      category: resolvedCategory,
      description: resolvedDesc,
      spec,
      customRules,
    });

    return json({
      ok: true,
      proposal: {
        suggested_skill_id: suggestedSkillId,
        name: resolvedName,
        category: resolvedCategory,
        description: resolvedDesc,
        template_spec: spec,
        custom_rules: customRules,
        content: skillMarkdown,
        source_storage_path: sourceStoragePath,
        analysis_metrics: docxMetrics
          ? {
              page_size: docxMetrics.page_size,
              margins_cm: docxMetrics.margins_cm,
              font_east_asia: docxMetrics.font_east_asia,
              body_size_pt: docxMetrics.body_size_pt,
              line_spacing: docxMetrics.line_spacing,
              blank_runs: docxMetrics.blank_runs,
              standalone_underline_lines: docxMetrics.standalone_underline_lines,
              table_count: docxMetrics.table_count,
              formula_count: docxMetrics.formula_count,
              image_count: docxMetrics.image_count,
            }
          : null,
      },
      external_send: false,
    });
  }

  return null;
}
