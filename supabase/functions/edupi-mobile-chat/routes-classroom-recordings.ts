/**
 * M86-C: Domain route module — Classroom Audio Recordings, Slice Uploads, Background Transcription,
 * Post-Class Review & School Classroom Evaluation Standards.
 * Extracted verbatim from edupi-mobile-chat/index.ts with zero HTTP/auth/CORS drift.
 */

import { ApiError, json, type requireWorkspaceAdmin } from "../_shared/http.ts";
import { extractTextFromOfficeBase64 } from "./calendar-pipeline.ts";
import {
  buildAdaptiveClassroomReviewPrompts,
  loadClassroomTeacherProfile,
  parseAdaptiveReviewLlmOutput,
  saveClassroomTeacherProfileMeta,
} from "./classroom-adaptive.ts";
import { mutateCoreReflection } from "./core-parity.ts";
import { dispatchPostIngestEvent } from "./event-bus.ts";
import { authorizeAndConsumeVoiceCall, resolveWorkspaceQuotaPolicy } from "./crypto-quota.ts";
import {
  buildClassroomStandardSkillId,
  buildClassroomStandardSkillMarkdown,
  normalizeRubricDimensions,
  type ClassroomStandardDimension,
  type ClassroomStandardRubric,
} from "./harness.ts";
import type { CloudLlmConfigLike } from "./l4-engine.ts";
import { isSafeWorkspaceStorageKey } from "./security-guards.ts";
import {
  extractPassiveGraphRecordsFromText,
  persistPassiveGraphExtractions,
} from "./student-graph-fusion.ts";
import {
  resolveQwenVoiceConfig,
  runQwenRealtimeAudio,
  transcribeCompressedWithQwenHttp,
  transcribeWithOpenAiFast,
} from "./voice.ts";

type WorkspaceContext = Awaited<ReturnType<typeof requireWorkspaceAdmin>>;
type AdminDb = WorkspaceContext["adminDb"];

export interface ClassroomRecordingsRouteDeps {
  text: (value: unknown, max?: number) => string | null;
  longText: (value: unknown, max?: number) => string | null;
  getServerDefaultLlm: () => CloudLlmConfigLike | null;
  resolveCloudLlmConfig: (adminDb: AdminDb, workspaceId: string) => Promise<CloudLlmConfigLike | null>;
}

export async function handleClassroomRecordingsPost(
  action: string | null,
  body: Record<string, unknown>,
  request: Request,
  context: WorkspaceContext,
  deps: ClassroomRecordingsRouteDeps,
): Promise<Response | null> {
  const { text, longText, getServerDefaultLlm, resolveCloudLlmConfig } = deps;

  if (action === "classroom_live_nudge") {
    const llmCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    if (!llmCfg) {
      throw new ApiError(402, "byok_required", "请先在「模型与密钥库」填入您的 API Key 后再开启课中 AI 把脉");
    }

    const lessonTitle = text(body.lesson_title, 120) || "本节课堂";
    const subject = text(body.subject, 40) || "";
    const className = text(body.class_name, 40) || "";
    const currentStage = text(body.current_stage, 60) || "当前环节";
    const remainingMin = typeof body.remaining_min === "number" ? Math.round(body.remaining_min) : 0;
    const uncovered = Array.isArray(body.uncovered_points)
      ? (body.uncovered_points as unknown[]).map((x) => String(x || "").trim()).filter(Boolean).slice(0, 8)
      : [];
    const transcriptTail = longText(body.transcript_tail, 700) || "";
    const fakeQ = typeof body.fake_question_count === "number" ? body.fake_question_count : 0;
    const monologueSec = typeof body.monologue_sec === "number" ? body.monologue_sec : 0;
    const waitTimeCount = typeof body.wait_time_count === "number" ? body.wait_time_count : 0;

    const systemPrompt =
      "你是安静、克制、专业的课堂实时教研副驾。请只输出 JSON：{\"kind\":\"missed_point|deepen|pace|praise\",\"nudge\":\"不超过28字的讲台单行轻提醒\",\"detail\":\"不超过70字的具体追问句或补漏动作\"}。禁止客套，禁止输出 JSON 以外任何文字。";
    const userPrompt = [
      `课程：${className} ${subject}《${lessonTitle}》`,
      `当前环节：${currentStage}（剩余约 ${remainingMin} 分钟）`,
      `待覆盖知识点：${uncovered.length > 0 ? uncovered.join("；") : "均已提及"}`,
      `声学与互动指标：连续单讲 ${monologueSec} 秒，候答静默(>=3s) ${waitTimeCount} 次，确认型提问(是不是/对吧) ${fakeQ} 次`,
      `最近片断字幕（端侧草稿，可能有错别字）：\n${transcriptTail || "（端侧暂无字幕，仅基于环节与声学指标给出节奏提醒）"}`,
    ].join("\n");

    const callNudgeModel = async (targetModel: string, timeoutMs: number): Promise<Response | null> => {
      try {
        return await fetch(`${llmCfg.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "EduPi-Cloud-Runtime/2.0",
            Authorization: `Bearer ${llmCfg.apiKey}`,
          },
          body: JSON.stringify({
            model: targetModel,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
            max_tokens: 220,
            temperature: 0.3,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return null;
      }
    };

    let llmResp = await callNudgeModel(llmCfg.modelId, 15_000);
    if ((!llmResp || !llmResp.ok) && llmCfg.fallbackModelId && llmCfg.fallbackModelId !== llmCfg.modelId) {
      llmResp = await callNudgeModel(llmCfg.fallbackModelId, 15_000);
    }
    if (!llmResp || !llmResp.ok) {
      throw new ApiError(502, "nudge_llm_failed", `课中把脉请求失败 (HTTP ${llmResp?.status ?? "timeout"})`);
    }
    const llmData = (await llmResp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const rawContent = (llmData.choices?.[0]?.message?.content || "").trim();
    let parsedNudge: { kind?: string; nudge?: string; detail?: string } = {};
    try {
      const m = rawContent.match(/\{[\s\S]*\}/);
      if (m) parsedNudge = JSON.parse(m[0]);
    } catch {
      parsedNudge = { kind: "pace", nudge: rawContent.slice(0, 32) || "节奏良好，注意留出学生完整表达时间", detail: rawContent.slice(0, 90) };
    }
    return json({
      ok: true,
      kind: parsedNudge.kind || "pace",
      nudge: parsedNudge.nudge || "节奏平稳，可抽 1 名同学用完整句复述理由",
      detail: parsedNudge.detail || "",
      tokens_used: llmData.usage?.total_tokens ?? null,
      external_send: false,
    });
  }

  // M56/M58: Cloud Persistence for Classroom Recordings (Preserves existing metadata & long transcripts safely)
  if (action === "classroom_recording_upsert") {
    const localSessionId = text(body.local_session_id, 160);
    if (!localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 local_session_id");
    }
    const lessonTitle = text(body.lesson_title, 140) || "课堂实录";
    const subject = text(body.subject, 60) || "";
    const className = text(body.class_name, 60) || "";
    const durationSec = typeof body.duration_sec === "number" && Number.isFinite(body.duration_sec) ? Math.max(0, Math.round(body.duration_sec)) : 0;
    const sliceCount = typeof body.slice_count === "number" && Number.isFinite(body.slice_count) ? Math.max(0, Math.round(body.slice_count)) : 0;
    const transcript = typeof body.transcript === "string" ? body.transcript.trim().slice(0, 60_000) : "";
    const incomingAsrSource = text(body.asr_source, 40) || "";
    const hasIncomingAcoustics = Boolean(
      body.acoustics && typeof body.acoustics === "object" && !Array.isArray(body.acoustics) && Object.keys(body.acoustics as Record<string, unknown>).length > 0,
    );
    const hasIncomingSnaps = Array.isArray(body.board_snaps) && body.board_snaps.length > 0;
    const recordedAt = text(body.recorded_at, 60) || new Date().toISOString();

    const { data: existing } = await context.adminDb
      .from("classroom_recordings")
      .select("recording_id, audio_storage_paths, transcript, review_status, asr_source, acoustics, board_snaps, slice_count, duration_sec")
      .eq("workspace_id", context.workspaceId)
      .eq("local_session_id", localSessionId)
      .maybeSingle();

    const finalTranscript =
      transcript.length >= String(existing?.transcript || "").length
        ? transcript
        : String(existing?.transcript || "");
    const finalAsrSource =
      incomingAsrSource ||
      String(existing?.asr_source || "") ||
      (finalTranscript.length >= 40 ? "ios_on_device" : "none");
    const finalAcoustics = hasIncomingAcoustics
      ? body.acoustics
      : (existing?.acoustics && typeof existing.acoustics === "object" ? existing.acoustics : {});
    const finalSnaps = hasIncomingSnaps
      ? body.board_snaps
      : (Array.isArray(existing?.board_snaps) ? existing.board_snaps : []);

    const { data: upserted, error: upErr } = await context.adminDb
      .from("classroom_recordings")
      .upsert(
        {
          workspace_id: context.workspaceId,
          local_session_id: localSessionId,
          lesson_title: lessonTitle,
          subject,
          class_name: className,
          recorded_at: recordedAt,
          duration_sec: Math.max(durationSec, Number(existing?.duration_sec || 0)),
          slice_count: Math.max(
            sliceCount,
            Number(existing?.slice_count || 0),
            Array.isArray(existing?.audio_storage_paths) ? existing.audio_storage_paths.length : 0,
          ),
          transcript: finalTranscript,
          asr_source: finalAsrSource,
          acoustics: finalAcoustics,
          board_snaps: finalSnaps,
          review_status: existing?.review_status || "uploaded",
          deleted_at: null,
          external_send: false,
        },
        { onConflict: "workspace_id,local_session_id" },
      )
      .select("recording_id, local_session_id, lesson_title, slice_count, audio_storage_paths, review_status")
      .single();

    if (upErr || !upserted) {
      throw new ApiError(500, "db_error", `保存课堂录音记录失败：${upErr?.message || "unknown"}`);
    }
    return json({ ok: true, recording: upserted, external_send: false });
  }

  // M58: Direct Signed Binary Upload URL for Classroom Audio Slices (eliminates base64 33% bloat & Edge proxy timeouts)
  if (action === "classroom_create_slice_upload_url") {
    const localSessionId = text(body.local_session_id, 160);
    if (!localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 local_session_id");
    }
    const safeSid = localSessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
    const sliceIndex = typeof body.slice_index === "number" && Number.isFinite(body.slice_index)
      ? Math.max(1, Math.min(200, Math.round(body.slice_index)))
      : 1;
    const totalSlices = typeof body.total_slices === "number" && Number.isFinite(body.total_slices)
      ? Math.max(sliceIndex, Math.min(200, Math.round(body.total_slices)))
      : sliceIndex;
    const reqExt = text(body.ext, 10)?.toLowerCase() === "caf" ? "caf" : "m4a";
    const contentType = reqExt === "caf" ? "audio/x-caf" : "audio/mp4";
    const padded = String(sliceIndex).padStart(3, "0");
    const storagePath = `${context.workspaceId}/classroom-recordings/${safeSid}/slice_${padded}.${reqExt}`;

    const { data: signed, error: signErr } = await context.adminClient.storage
      .from("edupi-materials")
      .createSignedUploadUrl(storagePath, { upsert: true });
    if (signErr || !signed?.signedUrl) {
      throw new ApiError(503, "storage_sign_failed", `生成音频直传链接失败：${signErr?.message || "unknown"}`);
    }
    const reqOrigin = new URL(request.url).origin;
    const publicBase = (
      Deno.env.get("PUBLIC_SUPABASE_URL")?.trim() ||
      (reqOrigin.startsWith("https://") ? reqOrigin : "https://edupi.intelliclass.online")
    ).replace(/\/+$/u, "");
    const parsed = new URL(signed.signedUrl);
    const publicUploadUrl = `${publicBase}${parsed.pathname}${parsed.search}`;

    return json({
      ok: true,
      storage_path: storagePath,
      signed_upload_url: publicUploadUrl,
      token: signed.token || "",
      content_type: contentType,
      slice_index: sliceIndex,
      total_slices: totalSlices,
      external_send: false,
    });
  }

  if (action === "classroom_confirm_slice_upload") {
    const localSessionId = text(body.local_session_id, 160);
    const storagePath = text(body.storage_path, 400);
    if (!localSessionId || !storagePath) {
      throw new ApiError(400, "invalid_request", "缺少 local_session_id 或 storage_path");
    }
    const safeSid = localSessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
    const sliceIndex = typeof body.slice_index === "number" && Number.isFinite(body.slice_index)
      ? Math.max(1, Math.min(200, Math.round(body.slice_index)))
      : 1;
    const totalSlices = typeof body.total_slices === "number" && Number.isFinite(body.total_slices)
      ? Math.max(sliceIndex, Math.min(200, Math.round(body.total_slices)))
      : sliceIndex;
    const padded = String(sliceIndex).padStart(3, "0");
    const ext = storagePath.toLowerCase().endsWith(".caf") ? "caf" : "m4a";
    const expectedPath = `${context.workspaceId}/classroom-recordings/${safeSid}/slice_${padded}.${ext}`;
    if (storagePath !== expectedPath || storagePath.includes("..")) {
      throw new ApiError(400, "invalid_request", "音频存储路径与当前会话分片不匹配");
    }

    // Verify object ACTUALLY landed in Supabase Storage with valid non-empty bytes!
    const folderPath = `${context.workspaceId}/classroom-recordings/${safeSid}`;
    const fileName = `slice_${padded}.${ext}`;
    const { data: listed, error: listErr } = await context.adminClient.storage
      .from("edupi-materials")
      .list(folderPath, { search: fileName, limit: 10 });
    const foundObj = Array.isArray(listed) ? listed.find((f) => f.name === fileName) : null;
    const actualSize = Number((foundObj?.metadata as { size?: number } | undefined)?.size ?? 0);
    if (listErr || !foundObj || actualSize < 256) {
      throw new ApiError(409, "slice_not_uploaded", "云端尚未检测到有效音频切片文件，请重试上传");
    }

    const contentType = text(body.content_type, 60) || (ext === "caf" ? "audio/x-caf" : "audio/mp4");
    const durationSec = typeof body.duration_sec === "number" && Number.isFinite(body.duration_sec)
      ? Math.max(0, Math.round(body.duration_sec))
      : 0;

    // Atomic JSONB merge RPC (zero read-modify-write race & never clobbers metadata!)
    const { data: rpcRows, error: rpcErr } = await context.adminDb.rpc("append_classroom_audio_slice", {
      p_workspace_id: context.workspaceId,
      p_local_session_id: localSessionId,
      p_slice_index: sliceIndex,
      p_total_slices: totalSlices,
      p_storage_path: storagePath,
      p_bytes: actualSize,
      p_mime: contentType,
      p_lesson_title: text(body.lesson_title, 140) || "课堂实录",
      p_subject: text(body.subject, 60) || "",
      p_class_name: text(body.class_name, 60) || "",
      p_duration_sec: durationSec,
    });
    if (rpcErr || !Array.isArray(rpcRows) || rpcRows.length === 0) {
      throw new ApiError(500, "db_error", `登记直传音频切片失败：${rpcErr?.message || "录音可能已删除"}`);
    }
    const row = rpcRows[0] as { recording_id: string; slice_count: number; audio_storage_paths: Array<{ index: number; path: string; bytes: number; mime: string }> };
    const nextPaths = Array.isArray(row.audio_storage_paths) ? row.audio_storage_paths : [];

    return json({
      ok: true,
      recording_id: row.recording_id,
      slice_index: sliceIndex,
      total_slices: Math.max(totalSlices, Number(row.slice_count || 0)),
      storage_path: storagePath,
      bytes: actualSize,
      uploaded_count: nextPaths.length,
      audio_storage_paths: nextPaths,
      external_send: false,
    });
  }

  // M58: Extract / Save / Toggle School or Group Classroom Evaluation Standard as Reusable Workspace Skill
  if (action === "classroom_extract_standard") {
    const extractStartMs = Date.now();
    let rawText = typeof body.raw_text === "string" ? body.raw_text.trim().slice(0, 32_000) : "";
    let imageDataUrl =
      typeof body.image_data_url === "string" &&
      /^data:image\/[a-zA-Z0-9.+-]+;base64,/u.test(body.image_data_url) &&
      body.image_data_url.length <= 6_000_000
        ? body.image_data_url
        : "";
    const fileBase64 = typeof body.file_base64 === "string"
      ? body.file_base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "")
      : "";
    const fileName = (typeof body.file_name === "string" ? body.file_name.trim() : "").slice(0, 160) || "课堂评价标准.txt";
    const hintName = text(body.hint_name, 80) || "";

    const quota = await resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId, context.user.email);
    const primaryCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    const allowServerFallback = quota.allow_server_default_llm;
    const fallbackCfg = allowServerFallback ? getServerDefaultLlm() : null;
    if (!primaryCfg && !fallbackCfg) {
      throw new ApiError(402, "byok_required", "请先在「设置 → 模型与密钥库」填入您的 API Key 后再解析校本评价标准");
    }

    // 1. Document file path (.docx / .pdf / .txt / .md / .xlsx / .pptx / image file)
    if (!rawText && !imageDataUrl && fileBase64.length > 16) {
      if (fileBase64.length > 16 * 1024 * 1024) {
        throw new ApiError(413, "file_too_large", "文档体积超过 10MB 上限，请压缩后上传或直接拍照/粘贴核心维度");
      }
      const lower = fileName.toLowerCase();
      if (lower.endsWith(".doc")) {
        throw new ApiError(400, "unsupported_legacy_doc", "暂不支持旧版 .doc 二进制格式，请在 Word/WPS 中另存为 .docx 或 PDF，或直接拍照截图导入");
      }
      if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".webp")) {
        if (fileBase64.length > 6_000_000) {
          throw new ApiError(413, "image_too_large", "评价表图片过大，请裁剪至表格区域或降低清晰度后重试");
        }
        const mime = lower.endsWith(".png") ? "image/png" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg";
        imageDataUrl = `data:${mime};base64,${fileBase64}`;
      } else {
        const studioBase = (Deno.env.get("EDUPI_DOC_STUDIO_URL")?.trim() || "http://172.18.0.1:18766").replace(/\/+$/u, "");
        const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
        let scannedPdfDetected = false;
        try {
          const parseResp = await fetch(`${studioBase}/parse/document`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-EduPi-Service-Key": serviceRoleKey,
            },
            body: JSON.stringify({ content_base64: fileBase64, file_name: fileName }),
            signal: AbortSignal.timeout(20_000),
          });
          if (parseResp.ok) {
            const parsedDoc = (await parseResp.json()) as {
              extracted_text?: string;
              text?: string;
              content?: string;
              char_count?: number;
            };
            const charCount = Number(parsedDoc.char_count ?? 0);
            const candidateText = String(parsedDoc.extracted_text || parsedDoc.text || parsedDoc.content || "").trim();
            if (charCount > 0 && !candidateText.startsWith("（未能从该文件提取到可读文本")) {
              rawText = candidateText;
            } else if (lower.endsWith(".pdf")) {
              scannedPdfDetected = true;
            }
          }
        } catch {
          // fallback below
        }
        if (scannedPdfDetected) {
          throw new ApiError(400, "scanned_pdf", "这份 PDF 是纯图片扫描件，无法直接提取文字。请截图后点「拍照/选图导入」一键识别");
        }
        if (!rawText && (lower.endsWith(".docx") || lower.endsWith(".xlsx"))) {
          try {
            rawText = (await extractTextFromOfficeBase64(fileBase64, fileName)).trim();
          } catch {
            rawText = "";
          }
        }
        if (!rawText && (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv") || lower.endsWith(".tsv"))) {
          try {
            const bin = atob(fileBase64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            rawText = new TextDecoder("utf-8", { fatal: false }).decode(bytes).trim();
          } catch {
            rawText = "";
          }
        }
      }
    }

    if (!imageDataUrl && rawText.length < 15) {
      throw new ApiError(400, "empty_standard_text", "未读取到有效的评价标准文本，请粘贴文字、拍照截图或上传 Word (.docx) / Excel (.xlsx) / CSV / PDF / TXT 文档");
    }

    const qwenKey = Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "";
    const qwenBase = (
      Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() ||
      "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1"
    ).replace(/\/+$/u, "");
    const qwenVisionModel = Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max";

    const schemaRules = [
      "你是资深中小学教研专家。请将老师提供的学校/教育集团课堂评价标准整理为最紧凑的合法 JSON（无缩进无代码块无多余解释），供「审教案、生成教案、课堂实录自动分析」复用。",
      "输出结构：",
      '{"standard_name":"忠实取自原文标题的标准名称","school_or_group":"学校或集团名","summary":"一句话核心理念(≤50字)","dimensions":[{"name":"一级维度名","weight":0,"criteria":"核心要求(≤35字)","sub_indicators":[{"code":"1.1","name":"二级指标名","key_observation":"观测要点(≤35字)","levels":["初步尝试：核心判据(≤26字)","有效发生：核心判据(≤26字)","普遍深入：核心判据(≤26字)"]}]}]}',
      "硬性要求：\n1. 忠实原文绝不编造；若原文无权重则省略 weight 字段。\n2. 若原文含一级维度+二级指标（如 1.1~4.3）+分级描述，必须 100% 保留全部一级维度、全部二级指标与每项全部分级标签及关键量化数字（如百分比/分钟数），levels 一律按从低到高顺序排列为「等级名：核心判据」短字符串数组，且不要输出 indicators 字段以极速返回。\n3. 若原文只是单层维度无二级指标，则省略 sub_indicators 改填 indicators 短数组。\n4. 图片模糊或不含评价标准则返回 {\"dimensions\":[]}。",
      hintName ? `参考名称：${hintName}` : "",
    ].filter(Boolean).join("\n\n");

    const candidates: Array<{ baseUrl: string; apiKey: string; modelId: string; disableThinking?: boolean }> = [];
    const seen = new Set<string>();
    const pushCand = (
      baseUrl: string,
      apiKey: string,
      modelId: string,
      disableThinking = false,
    ) => {
      const bu = baseUrl.trim().replace(/\/+$/u, "");
      const ak = apiKey.trim();
      const mm = modelId.trim();
      if (!bu || !ak || !mm) return;
      const key = `${bu}|${mm}`;
      if (seen.has(key)) return;
      seen.add(key);
      candidates.push({ baseUrl: bu, apiKey: ak, modelId: mm, disableThinking });
    };
    const addCfg = (cfg: { baseUrl: string; apiKey: string; modelId: string; fallbackModelId?: string | null } | null) => {
      if (!cfg?.baseUrl || !cfg?.apiKey) return;
      const isAllowlistedHost = /dashscope|qianwen|intelliedu/iu.test(cfg.baseUrl);
      for (const m of [cfg.modelId, cfg.fallbackModelId || "", cfg.baseUrl.includes("api.deepseek.com") ? "deepseek-chat" : ""]) {
        if (!m) continue;
        const disableThinking = isAllowlistedHost || /^qwen/iu.test(m);
        pushCand(cfg.baseUrl, cfg.apiKey, m, disableThinking);
      }
    };

    // Fast path avoiding Deno 60s wall-clock kill & enforcing strict BYOK billing guard:
    // - Photo/Image: single-shot Vision->JSON (server Qwen ONLY when allowServerFallback is true; BYOK uses user's own model!)
    // - Server-default / sponsored: prioritize fast qwen3.8-max (enable_thinking:false ~6s) before slow reasoning defaults!
    // - Explicit user BYOK key: try user's own model first, then fast Qwen ONLY if allowServerFallback is true.
    if (imageDataUrl && !rawText) {
      if (allowServerFallback && qwenKey) {
        pushCand(qwenBase, qwenKey, qwenVisionModel, true);
      }
      if (primaryCfg && primaryCfg.source !== "server_default") addCfg(primaryCfg);
    } else if (primaryCfg && primaryCfg.source !== "server_default") {
      addCfg(primaryCfg);
      if (allowServerFallback && qwenKey) {
        pushCand(qwenBase, qwenKey, qwenVisionModel, true);
      }
      addCfg(fallbackCfg);
    } else {
      // Server-default: prioritize Qwen (honors enable_thinking:false natively, zero reasoning overhead!)
      if (allowServerFallback && qwenKey) {
        pushCand(qwenBase, qwenKey, qwenVisionModel, true);
      }
      addCfg(fallbackCfg);
      addCfg(primaryCfg);
    }

    if (candidates.length === 0) {
      throw new ApiError(402, "byok_required", "请先配置可用模型后再解析评价标准");
    }

    const extractPrompt = `${schemaRules}\n\n原始评价标准文本：\n${rawText.slice(0, 16_000)}`;

    let parsedOut: Record<string, unknown> | null = null;
    let normalizedDims: ClassroomStandardDimension[] = [];
    let lastErr = "";
    let sawEmptyFromModel = false;
    for (let candIdx = 0; candIdx < candidates.length; candIdx += 1) {
      const cand = candidates[candIdx];
      const remainingMs = 54_000 - (Date.now() - extractStartMs);
      if (remainingMs < 5_000) {
        lastErr = lastErr || "解析超时，请重试";
        break;
      }
      const hasMoreCandidates = candIdx < candidates.length - 1;
      const perCandCap = imageDataUrl && !rawText ? 40_000 : hasMoreCandidates ? 34_000 : 48_000;
      const reqTimeoutMs = Math.min(perCandCap, Math.max(6_000, remainingMs));
      try {
        const url = `${cand.baseUrl}/chat/completions`;
        const userMessageContent =
          imageDataUrl && !rawText
            ? [
                {
                  type: "text",
                  text: `${schemaRules}\n\n请直接读取这张纸质/截图课堂评价表中的所有一级维度、二级细项、等级描述与权重细则，并按上述格式输出严格 JSON：`,
                },
                {
                  type: "image_url",
                  image_url: { url: imageDataUrl },
                },
              ]
            : extractPrompt;
        const reqBody: Record<string, unknown> = {
          model: cand.modelId,
          temperature: 0.12,
          max_tokens: 4200,
          messages: [
            { role: "system", content: "你只输出严格合法 JSON，不要输出其他任何字符。" },
            { role: "user", content: userMessageContent },
          ],
        };
        if (cand.disableThinking) {
          reqBody.enable_thinking = false;
        }
        let resp = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cand.apiKey}`,
          },
          body: JSON.stringify(reqBody),
          signal: AbortSignal.timeout(reqTimeoutMs),
        });
        if (!resp.ok && (resp.status === 400 || resp.status === 422) && cand.disableThinking) {
          const retryRemain = 50_000 - (Date.now() - extractStartMs);
          if (retryRemain >= 5_000) {
            delete reqBody.enable_thinking;
            resp = await fetch(url, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${cand.apiKey}`,
              },
              body: JSON.stringify(reqBody),
              signal: AbortSignal.timeout(Math.min(reqTimeoutMs, retryRemain)),
            });
          }
        }
        if (!resp.ok) {
          lastErr = `HTTP ${resp.status}`;
          continue;
        }
        const j = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        let content = String(j?.choices?.[0]?.message?.content || "").trim();
        content = content.replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
        const sIdx = content.indexOf("{");
        const eIdx = content.lastIndexOf("}");
        if (sIdx >= 0 && eIdx > sIdx) content = content.slice(sIdx, eIdx + 1);
        const obj = JSON.parse(content) as Record<string, unknown>;
        const dims = normalizeRubricDimensions(obj?.dimensions, false);
        if (dims.length > 0) {
          parsedOut = obj;
          normalizedDims = dims;
          break;
        }
        sawEmptyFromModel = true;
        lastErr = "模型返回维度列表为空";
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
      }
    }

    if (!parsedOut || normalizedDims.length === 0) {
      if (imageDataUrl && !rawText && sawEmptyFromModel) {
        throw new ApiError(400, "empty_standard_image", "未能从图片中识别到清晰的评价标准维度，请对焦重拍或直接粘贴文本/上传 Word 或 PDF");
      }
      throw new ApiError(502, "standard_extract_failed", `解析评价标准失败：${lastErr || "模型未返回结构化维度"}`);
    }

    const standardName = String(parsedOut.standard_name || hintName || fileName.replace(/\.[^.]+$/u, "") || "本校课堂评价标准").trim().slice(0, 80);
    const schoolOrGroup = String(parsedOut.school_or_group || "").trim().slice(0, 80);
    const summary = String(parsedOut.summary || "").trim().slice(0, 260);
    const rubric: ClassroomStandardRubric = {
      standard_name: standardName,
      ...(schoolOrGroup ? { school_or_group: schoolOrGroup } : {}),
      summary: summary || `包含 ${normalizedDims.map((d) => d.name).join("、")} 等 ${normalizedDims.length} 个核心维度。`,
      dimensions: normalizedDims,
      applicable_scenarios: ["lesson_plan_review", "lesson_plan_generation", "classroom_live_analysis"],
    };
    const skillMarkdown = buildClassroomStandardSkillMarkdown(rubric);
    const suggestedSkillId = buildClassroomStandardSkillId(rubric.standard_name);

    return json({
      ok: true,
      proposal: {
        suggested_skill_id: suggestedSkillId,
        standard_name: rubric.standard_name,
        school_or_group: rubric.school_or_group || "",
        summary: rubric.summary || "",
        dimensions: rubric.dimensions,
        skill_markdown: skillMarkdown,
      },
      external_send: false,
    });
  }

  if (action === "classroom_save_standard_skill") {
    const standardName = text(body.standard_name, 80);
    if (!standardName) {
      throw new ApiError(400, "invalid_request", "缺少评价标准名称");
    }
    const schoolOrGroup = text(body.school_or_group, 80) || "";
    const summary = text(body.summary, 300) || "";
    const dimensions = normalizeRubricDimensions(body.dimensions, false);

    if (dimensions.length === 0) {
      throw new ApiError(400, "invalid_request", "请至少包含 1 个有效评价维度");
    }

    const subIndicatorTotal = dimensions.reduce(
      (acc, d) => acc + (Array.isArray(d.sub_indicators) ? d.sub_indicators.length : 0),
      0,
    );
    const rubric: ClassroomStandardRubric = {
      standard_name: standardName,
      ...(schoolOrGroup ? { school_or_group: schoolOrGroup } : {}),
      summary: summary || `涵盖 ${dimensions.map((d) => d.name).join("、")} 等 ${dimensions.length} 个核心评价维度${subIndicatorTotal > 0 ? `（含 ${subIndicatorTotal} 条二级细项）` : ""}。`,
      dimensions,
      applicable_scenarios: ["lesson_plan_review", "lesson_plan_generation", "classroom_live_analysis"],
    };

    const customMd = typeof body.skill_markdown === "string" ? body.skill_markdown.trim().slice(0, 24_000) : "";
    const skillMarkdown = customMd.length >= 60 ? customMd : buildClassroomStandardSkillMarkdown(rubric);
    const reqSkillId = text(body.skill_id, 120) || "";
    if (reqSkillId.startsWith("builtin-")) {
      throw new ApiError(400, "reserved_skill_id", "不可覆盖系统内置技能，请使用独立的校本标准 ID");
    }
    const safeSkillId =
      reqSkillId && reqSkillId.startsWith("std-")
        ? reqSkillId
        : buildClassroomStandardSkillId(standardName);
    const enabled = body.enabled !== false;
    const applyToClassroom = body.apply_to_classroom !== false;

    const { data: saved, error: saveErr } = await context.adminDb
      .from("workspace_skills")
      .upsert(
        {
          workspace_id: context.workspaceId,
          skill_id: safeSkillId,
          name: standardName,
          description: rubric.summary || `校本课堂评价标准（${dimensions.length} 个维度）`,
          content: skillMarkdown,
          source: "custom",
          enabled,
          skill_kind: "classroom_standard",
          apply_to_classroom: applyToClassroom,
          rubric_json: rubric,
          updated_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,skill_id" },
      )
      .select("skill_id, name, description, content, source, enabled, skill_kind, apply_to_classroom, rubric_json, updated_at")
      .single();

    if (saveErr) {
      throw new ApiError(500, "db_error", `保存校本课堂评价标准失败：${saveErr.message}`);
    }
    return json({ ok: true, standard: saved, external_send: false });
  }

  if (action === "classroom_toggle_standard") {
    const skillId = text(body.skill_id, 120);
    if (!skillId) {
      throw new ApiError(400, "invalid_request", "缺少 skill_id");
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
    if (typeof body.apply_to_classroom === "boolean") patch.apply_to_classroom = body.apply_to_classroom;
    const { data: updated, error: updErr } = await context.adminDb
      .from("workspace_skills")
      .update(patch)
      .eq("workspace_id", context.workspaceId)
      .eq("skill_id", skillId)
      .eq("skill_kind", "classroom_standard")
      .select("skill_id, name, enabled, apply_to_classroom")
      .maybeSingle();
    if (updErr) {
      throw new ApiError(500, "db_error", `更新评价标准开关失败：${updErr.message}`);
    }
    if (!updated) {
      throw new ApiError(404, "not_found", "未找到对应的校本课堂评价标准");
    }
    return json({ ok: true, standard: updated, external_send: false });
  }

  if (action === "classroom_upload_slice") {
    const localSessionId = text(body.local_session_id, 160);
    if (!localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 local_session_id");
    }
    const safeSid = localSessionId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
    const sliceIndex = typeof body.slice_index === "number" && Number.isFinite(body.slice_index)
      ? Math.max(1, Math.min(200, Math.round(body.slice_index)))
      : 1;
    const totalSlices = typeof body.total_slices === "number" && Number.isFinite(body.total_slices)
      ? Math.max(sliceIndex, Math.min(200, Math.round(body.total_slices)))
      : sliceIndex;
    const rawB64 = typeof body.audio_base64 === "string"
      ? body.audio_base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "")
      : "";
    if (rawB64.length < 128) {
      throw new ApiError(400, "empty_slice", "音频切片为空");
    }
    if (rawB64.length > 10_000_000) {
      throw new ApiError(413, "slice_too_large", "单段音频切片过大");
    }
    const binStr = atob(rawB64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    const isCaf = bytes.length >= 4 && bytes[0] === 0x63 && bytes[1] === 0x61 && bytes[2] === 0x66 && bytes[3] === 0x66;
    const ext = isCaf ? "caf" : "m4a";
    const contentType = isCaf ? "audio/x-caf" : "audio/mp4";
    const padded = String(sliceIndex).padStart(3, "0");
    const storagePath = `${context.workspaceId}/classroom-recordings/${safeSid}/slice_${padded}.${ext}`;

    const { error: uploadErr } = await context.adminClient.storage
      .from("edupi-materials")
      .upload(storagePath, bytes, { contentType, upsert: true });
    if (uploadErr) {
      throw new ApiError(503, "storage_upload_failed", `上传音频切片失败：${uploadErr.message}`);
    }

    const durationSec = typeof body.duration_sec === "number" && Number.isFinite(body.duration_sec)
      ? Math.max(0, Math.round(body.duration_sec))
      : 0;
    const { data: rpcRows, error: rpcErr } = await context.adminDb.rpc("append_classroom_audio_slice", {
      p_workspace_id: context.workspaceId,
      p_local_session_id: localSessionId,
      p_slice_index: sliceIndex,
      p_total_slices: totalSlices,
      p_storage_path: storagePath,
      p_bytes: bytes.length,
      p_mime: contentType,
      p_lesson_title: text(body.lesson_title, 140) || "课堂实录",
      p_subject: text(body.subject, 60) || "",
      p_class_name: text(body.class_name, 60) || "",
      p_duration_sec: durationSec,
    });
    if (rpcErr || !Array.isArray(rpcRows) || rpcRows.length === 0) {
      throw new ApiError(500, "db_error", `登记音频切片失败：${rpcErr?.message || "unknown"}`);
    }
    const row = rpcRows[0] as { recording_id: string; slice_count: number; audio_storage_paths: Array<{ index: number; path: string; bytes: number; mime: string }> };
    const nextPaths = Array.isArray(row.audio_storage_paths) ? row.audio_storage_paths : [];

    return json({
      ok: true,
      recording_id: row.recording_id,
      slice_index: sliceIndex,
      total_slices: Math.max(totalSlices, Number(row.slice_count || 0)),
      storage_path: storagePath,
      bytes: bytes.length,
      uploaded_count: nextPaths.length,
      audio_storage_paths: nextPaths,
      external_send: false,
    });
  }

  if (action === "classroom_recording_delete") {
    const recordingId = text(body.recording_id, 120);
    const localSessionId = text(body.local_session_id, 160);
    if (!recordingId && !localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 recording_id 或 local_session_id");
    }
    let query = context.adminDb
      .from("classroom_recordings")
      .select("recording_id, audio_storage_paths")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null);
    query = recordingId ? query.eq("recording_id", recordingId) : query.eq("local_session_id", localSessionId!);
    const { data: target } = await query.maybeSingle();
    if (!target) {
      return json({ ok: true, deleted: false, external_send: false });
    }
    const paths = Array.isArray(target.audio_storage_paths)
      ? (target.audio_storage_paths as Array<{ path?: string }>)
          .map((p) => p?.path)
          .filter((p): p is string => typeof p === "string" && p.startsWith(`${context.workspaceId}/`))
      : [];
    if (paths.length > 0) {
      await context.adminClient.storage.from("edupi-materials").remove(paths).catch(() => {});
    }
    await context.adminDb
      .from("classroom_recordings")
      .update({ deleted_at: new Date().toISOString() })
      .eq("workspace_id", context.workspaceId)
      .eq("recording_id", target.recording_id);
    return json({ ok: true, deleted: true, removed_files: paths.length, external_send: false });
  }

  if (action === "classroom_recording_rename") {
    const recordingId = text(body.recording_id, 120);
    const localSessionId = text(body.local_session_id, 160);
    const lessonTitle = text(body.lesson_title, 140);
    const subject = body.subject !== undefined ? text(body.subject, 60) || "" : undefined;
    const className = body.class_name !== undefined ? text(body.class_name, 60) || "" : undefined;
    if ((!recordingId && !localSessionId) || !lessonTitle) {
      throw new ApiError(400, "invalid_request", "缺少录音标识或新课题名");
    }
    const patch: Record<string, unknown> = { lesson_title: lessonTitle };
    if (subject !== undefined) patch.subject = subject;
    if (className !== undefined) patch.class_name = className;

    let query = context.adminDb
      .from("classroom_recordings")
      .update(patch)
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null);
    query = recordingId ? query.eq("recording_id", recordingId) : query.eq("local_session_id", localSessionId!);
    const { data: updated, error: updErr } = await query
      .select("recording_id, local_session_id, lesson_title, subject, class_name")
      .maybeSingle();
    if (updErr) {
      throw new ApiError(500, "db_error", `重命名课堂录音失败：${updErr.message}`);
    }
    return json({ ok: true, recording: updated, external_send: false });
  }

  // M57: Dispatch True Cloud Background ASR (gpt-4o-mini-transcribe) + Auto Summary/Polish/MindMap/Multi-Dim Teaching Analysis
  if (action === "classroom_start_background_job") {
    const recordingId = text(body.recording_id, 120);
    const localSessionId = text(body.local_session_id, 160);
    const forceAsr = body.force_asr === true;
    if (!recordingId && !localSessionId) {
      throw new ApiError(400, "invalid_request", "缺少 recording_id 或 local_session_id");
    }

    const llmCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    if (!llmCfg) {
      throw new ApiError(402, "byok_required", "请先在「设置 → 模型与密钥库」填入您的 API Key 后再开启云端分析");
    }

    let query = context.adminDb
      .from("classroom_recordings")
      .select("*")
      .eq("workspace_id", context.workspaceId)
      .is("deleted_at", null);
    query = recordingId ? query.eq("recording_id", recordingId) : query.eq("local_session_id", localSessionId!);
    const { data: row, error: rowErr } = await query.maybeSingle();
    if (rowErr || !row) {
      throw new ApiError(404, "not_found", "未找到对应的云端录音记录，请先备份录音切片");
    }

    const [teacherProfile, quota, stdRes] = await Promise.all([
      loadClassroomTeacherProfile(context.adminDb, context.workspaceId),
      resolveWorkspaceQuotaPolicy(context.adminDb, context.workspaceId, context.user.email),
      context.adminDb
        .from("workspace_skills")
        .select("skill_id, name, description, rubric_json, content")
        .eq("workspace_id", context.workspaceId)
        .eq("skill_kind", "classroom_standard")
        .eq("enabled", true)
        .eq("apply_to_classroom", true)
        .order("updated_at", { ascending: false })
        .limit(4),
    ]);
    if (stdRes.error) {
      console.warn("[classroom_start_background_job] failed to load classroom standards:", stdRes.error.message);
    }
    const activeClassroomStandards = Array.isArray(stdRes.data) ? stdRes.data : [];
    const paths = Array.isArray(row.audio_storage_paths) ? row.audio_storage_paths : [];
    const existingTranscript = typeof row.transcript === "string" ? row.transcript : "";
    if (paths.length === 0 && existingTranscript.trim().length < 20) {
      throw new ApiError(400, "no_audio_or_transcript", "当前云端还没有音频切片或逐字稿，请先上传音频");
    }

    const durMin = Math.max(1, Number(row.duration_sec || 60) / 60);
    const willRunAsr =
      paths.length > 0 &&
      (forceAsr || existingTranscript.trim().length < 60 || (Number(row.duration_sec || 0) >= 180 && existingTranscript.trim().length / durMin < 20));

    let voiceAuth: Awaited<ReturnType<typeof authorizeAndConsumeVoiceCall>> | null = null;
    if (willRunAsr) {
      voiceAuth = await authorizeAndConsumeVoiceCall({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        userEmail: context.user.email,
        consumeQuota: true,
      });
      if (!voiceAuth.allowed) {
        throw new ApiError(
          402,
          voiceAuth.code || "voice_quota_exceeded",
          voiceAuth.error || "云端课堂转写需自备 OpenAI 或阿里云通义语音 API Key",
        );
      }
    }

    // Mark processing state immediately so client UI updates instantaneously
    await context.adminDb
      .from("classroom_recordings")
      .update({
        review_status: "processing",
        processing_stage: willRunAsr
          ? `已提交云端后台，准备转写 ${paths.length} 段音频…`
          : activeClassroomStandards.length > 0
            ? `复用已有逐字稿，正在按「${String(activeClassroomStandards[0].name || "本校标准")}」与全维指标重新评估…`
            : "复用已有逐字稿，正在生成全维度课堂分析与思维图谱…",
        processing_progress: willRunAsr ? 5 : 68,
        asr_model: willRunAsr ? "gpt-4o-mini-transcribe" : String(row.asr_model || row.asr_source || ""),
        review_error: null,
      })
      .eq("workspace_id", context.workspaceId)
      .eq("recording_id", row.recording_id);

    const studioBase = (Deno.env.get("EDUPI_DOC_STUDIO_URL")?.trim() || "http://172.18.0.1:18766").replace(/\/+$/u, "");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
    const allowServerFallback = quota.allow_server_default_llm;
    const serverDefaultLlm = allowServerFallback ? getServerDefaultLlm() : null;
    const qwenFallbackKey = allowServerFallback ? (Deno.env.get("QWEN_AUDIO_API_KEY")?.trim() || "") : "";
    const qwenFallbackBase = (
      Deno.env.get("QWEN_AUDIO_BASE_URL")?.trim() ||
      "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1"
    ).replace(/\/+$/u, "");
    const qwenFallbackModel = Deno.env.get("QWEN_VISION_MODEL")?.trim() || "qwen3.8-max";
    const useQwenPrimaryForServerDefault = Boolean(qwenFallbackKey && llmCfg.source === "server_default");
    const resolvedPrimaryLlm = useQwenPrimaryForServerDefault
      ? {
          base_url: qwenFallbackBase,
          api_key: qwenFallbackKey,
          model_id: qwenFallbackModel,
          fallback_model_id: "",
        }
      : {
          base_url: llmCfg.baseUrl,
          api_key: llmCfg.apiKey,
          model_id: llmCfg.modelId,
          fallback_model_id: llmCfg.fallbackModelId || "",
        };
    const resolvedFallbackLlm = useQwenPrimaryForServerDefault
      ? serverDefaultLlm
        ? {
            base_url: serverDefaultLlm.baseUrl,
            api_key: serverDefaultLlm.apiKey,
            model_id: serverDefaultLlm.modelId,
            fallback_model_id: serverDefaultLlm.fallbackModelId || "",
          }
        : null
      : qwenFallbackKey
        ? {
            base_url: qwenFallbackBase,
            api_key: qwenFallbackKey,
            model_id: qwenFallbackModel,
            fallback_model_id: "",
          }
        : serverDefaultLlm
          ? {
              base_url: serverDefaultLlm.baseUrl,
              api_key: serverDefaultLlm.apiKey,
              model_id: serverDefaultLlm.modelId,
              fallback_model_id: serverDefaultLlm.fallbackModelId || "",
            }
          : null;
    const rollbackProcessingOnDispatchFailure = async (reason: string) => {
      await context.adminDb
        .from("classroom_recordings")
        .update({
          review_status: "failed",
          processing_stage: "调度失败",
          processing_progress: 0,
          review_error: reason.slice(0, 260),
        })
        .eq("workspace_id", context.workspaceId)
        .eq("recording_id", row.recording_id);
    };

    let dispatchResp: Response;
    try {
      dispatchResp = await fetch(`${studioBase}/classroom/process`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-EduPi-Service-Key": serviceRoleKey,
        },
        body: JSON.stringify({
          workspace_id: context.workspaceId,
          recording_id: String(row.recording_id),
          local_session_id: String(row.local_session_id || ""),
          lesson_title: String(row.lesson_title || "课堂实录"),
          subject: String(row.subject || "学科"),
          class_name: String(row.class_name || "当前班级"),
          duration_sec: Number(row.duration_sec || 60),
          acoustics: row.acoustics || {},
          audio_storage_paths: paths,
          existing_transcript: existingTranscript,
          force_asr: forceAsr,
          llm_cfg: resolvedPrimaryLlm,
          fallback_llm_cfg: resolvedFallbackLlm,
          asr_api_key_override: voiceAuth?.using_custom_key ? voiceAuth.custom_api_key : null,
          asr_kind_override: voiceAuth?.effective_kind || "",
          allow_server_asr_key: Boolean(willRunAsr && voiceAuth?.allow_server_fallback),
          teacher_profile: {
            stage: teacherProfile.stage,
            recorded_sessions_count: teacherProfile.recorded_sessions_count,
            adopted_dimensions: teacherProfile.adopted_dimensions,
            dismissed_keys: teacherProfile.dismissed_keys,
          },
          classroom_standards: activeClassroomStandards,
        }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch (dispatchErr) {
      const msg = dispatchErr instanceof Error ? dispatchErr.message : String(dispatchErr);
      await rollbackProcessingOnDispatchFailure(`后台分析服务暂不可达：${msg}`);
      throw new ApiError(503, "background_dispatch_failed", `云端后台任务调度超时或暂不可达，音频已安全保存，请稍后重试`);
    }

    if (!dispatchResp.ok) {
      const errBody = await dispatchResp.text().catch(() => "");
      await rollbackProcessingOnDispatchFailure(`后台服务暂未响应 (${dispatchResp.status})`);
      throw new ApiError(503, "background_dispatch_failed", `云端后台任务调度失败：${errBody.slice(0, 140)}`);
    }

    const queuedRes = (await dispatchResp.json().catch(() => ({}))) as {
      already_running?: boolean;
      asr_model?: string;
    };

    return json({
      ok: true,
      queued: true,
      already_running: Boolean(queuedRes.already_running),
      recording_id: String(row.recording_id),
      local_session_id: String(row.local_session_id || ""),
      asr_model: queuedRes.asr_model || "gpt-4o-mini-transcribe",
      external_send: false,
    });
  }

  // M55/M56: Per-slice Native .m4a Cloud ASR for Long-Duration Classroom Recordings (45–90+ min)
  if (action === "classroom_transcribe_slice") {
    let audioBase64 = typeof body.audio_base64 === "string" ? body.audio_base64.trim() : "";
    const storagePath = text(body.storage_path, 400);
    const sliceIndex = typeof body.slice_index === "number" ? Math.max(1, Math.round(body.slice_index)) : 1;
    const totalSlices = typeof body.total_slices === "number" ? Math.max(sliceIndex, Math.round(body.total_slices)) : sliceIndex;

    // Allow transcribing directly from an already-uploaded cloud slice in edupi-materials!
    if (audioBase64.length < 200 && storagePath) {
      if (!isSafeWorkspaceStorageKey(context.workspaceId, storagePath)) {
        throw new ApiError(400, "invalid_request", "无效的音频存储路径");
      }
      const { data: dlBlob, error: dlErr } = await context.adminClient.storage
        .from("edupi-materials")
        .download(storagePath);
      if (dlErr || !dlBlob) {
        throw new ApiError(404, "slice_not_found", "云端音频切片不存在或下载失败");
      }
      const buf = new Uint8Array(await dlBlob.arrayBuffer());
      let bin = "";
      const chunk = 0x8000;
      for (let i = 0; i < buf.length; i += chunk) {
        bin += String.fromCharCode(...buf.subarray(i, i + chunk));
      }
      audioBase64 = btoa(bin);
    }

    if (audioBase64.length < 200) {
      return json({ ok: true, slice_index: sliceIndex, total_slices: totalSlices, transcript: "", asr_source: "empty" });
    }
    if (audioBase64.length > 9_000_000) {
      throw new ApiError(413, "slice_too_large", "单段音频切片过大，请分段上传");
    }

    const voiceAuth = await authorizeAndConsumeVoiceCall({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      userEmail: context.user.email,
      consumeQuota: true,
    });
    if (!voiceAuth.allowed) {
      throw new ApiError(402, voiceAuth.code || "voice_asr_unavailable", voiceAuth.error || voiceAuth.reason || "当前未配置可用的云端语音转写服务");
    }

    let transcript = "";
    let asrSource = "none";
    let lastAsrError = "";
    const canTryOpenAi =
      voiceAuth.allow_server_fallback ||
      (voiceAuth.using_custom_key && voiceAuth.effective_kind === "openai" && Boolean(voiceAuth.custom_api_key));
    const canTryQwen =
      voiceAuth.allow_server_fallback ||
      (voiceAuth.using_custom_key && voiceAuth.effective_kind === "qwen" && Boolean(voiceAuth.custom_api_key));
    if (canTryOpenAi) {
      try {
        const fast = await transcribeWithOpenAiFast(
          audioBase64,
          voiceAuth.using_custom_key && voiceAuth.effective_kind === "openai" ? voiceAuth.custom_api_key : null,
          { timeoutMs: 28_000, allowServerFallback: voiceAuth.allow_server_fallback },
        );
        if (fast?.transcript?.trim()) {
          transcript = fast.transcript.trim();
          asrSource = fast.model || "openai_whisper";
        }
      } catch (err) {
        lastAsrError = err instanceof Error ? err.message : String(err);
      }
    }
    if (!transcript && canTryQwen) {
      try {
        const qHttp = await transcribeCompressedWithQwenHttp(
          audioBase64,
          voiceAuth.using_custom_key && voiceAuth.effective_kind === "qwen" ? voiceAuth.custom_api_key : null,
          { allowServerFallback: voiceAuth.allow_server_fallback },
        );
        if (qHttp?.transcript?.trim()) {
          transcript = qHttp.transcript.trim();
          asrSource = qHttp.model || "qwen_http_asr";
        }
      } catch (err) {
        lastAsrError = lastAsrError || (err instanceof Error ? err.message : String(err));
      }
    }

    return json({
      ok: true,
      slice_index: sliceIndex,
      total_slices: totalSlices,
      transcript,
      asr_source: asrSource,
      ...(lastAsrError && !transcript ? { warning: lastAsrError.slice(0, 160) } : {}),
    });
  }

  // M45: Post-Class Auto Transcribe + Obsidian Evidence-Grade Classroom Review
  if (action === "classroom_post_review") {
    const llmCfg = await resolveCloudLlmConfig(context.adminDb, context.workspaceId, context.user.email);
    if (!llmCfg) {
      throw new ApiError(402, "byok_required", "请先在「模型与密钥库」填入您的 API Key 后再生成课后复盘");
    }

    const lessonTitle = text(body.lesson_title, 140) || "未命名课堂实录";
    const subject = text(body.subject, 60) || "学科";
    const className = text(body.class_name, 60) || "当前班级";
    const durationSec = typeof body.duration_sec === "number" ? Math.max(1, Math.round(body.duration_sec)) : 0;
    const autoDeleteDays = typeof body.auto_delete_audio_days === "number" ? body.auto_delete_audio_days : 7;
    let transcript = longText(body.live_transcript, 40000) || "";

    // Optional cloud high-precision ASR fallback when on-device speech caption was empty or sparse
    const slicesB64 = Array.isArray(body.audio_slices_base64)
      ? (body.audio_slices_base64 as unknown[]).filter((s): s is string => typeof s === "string" && s.length > 200).slice(0, 3)
      : [];
    let asrSource = transcript.length >= 40 ? "ios_on_device" : "none";
    if (transcript.length < 40 && slicesB64.length > 0) {
      const voiceAuth = await authorizeAndConsumeVoiceCall({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        userEmail: context.user.email,
        consumeQuota: true,
      });
      if (voiceAuth.allowed) {
        const canTryOpenAi =
          voiceAuth.allow_server_fallback ||
          (voiceAuth.using_custom_key && voiceAuth.effective_kind === "openai" && Boolean(voiceAuth.custom_api_key));
        const qcfgBase = resolveQwenVoiceConfig();
        const qcfg =
          voiceAuth.using_custom_key && voiceAuth.effective_kind === "qwen" && voiceAuth.custom_api_key && qcfgBase
            ? { ...qcfgBase, apiKey: voiceAuth.custom_api_key }
            : voiceAuth.allow_server_fallback
              ? qcfgBase
              : null;
        const asrParts: string[] = [];
        for (const b64 of slicesB64) {
          if (canTryOpenAi) {
            try {
              const fast = await transcribeWithOpenAiFast(
                b64,
                voiceAuth.using_custom_key && voiceAuth.effective_kind === "openai" ? voiceAuth.custom_api_key : null,
                { allowServerFallback: voiceAuth.allow_server_fallback },
              );
              if (fast?.transcript?.trim()) {
                asrParts.push(fast.transcript.trim());
                continue;
              }
            } catch {
              // fallback to Qwen ASR only when authorized
            }
          }
          if (qcfg) {
            try {
              const qHttp = await transcribeCompressedWithQwenHttp(
                b64,
                voiceAuth.using_custom_key && voiceAuth.effective_kind === "qwen" ? voiceAuth.custom_api_key : null,
                { allowServerFallback: voiceAuth.allow_server_fallback },
              );
              if (qHttp?.transcript?.trim()) {
                asrParts.push(qHttp.transcript.trim());
                continue;
              }
              if (qHttp && qHttp.model.includes("@relay")) {
                continue;
              }
            } catch {
              // fallback to Qwen Realtime WAV ASR
            }
            try {
              const qRes = await runQwenRealtimeAudio(qcfg, { mode: "asr_only", audioBase64: b64 });
              if (qRes.user_transcript?.trim()) asrParts.push(qRes.user_transcript.trim());
            } catch {
              // continue best effort
            }
          }
        }
        if (asrParts.length > 0) {
          transcript = asrParts.join("\n");
          asrSource = "cloud_asr";
        }
      }
    }

    const stages = Array.isArray(body.stages) ? (body.stages as Array<Record<string, unknown>>) : [];
    const checklist = Array.isArray(body.checklist) ? (body.checklist as Array<Record<string, unknown>>) : [];
    const acoustics = (body.acoustics && typeof body.acoustics === "object")
      ? (body.acoustics as Record<string, unknown>)
      : {};
    const boardSnaps = Array.isArray(body.board_snaps) ? (body.board_snaps as Array<Record<string, unknown>>) : [];

    // Load adaptive teacher classroom profile so AI adapts progressively to the teacher instead of dumping rigid forms
    const teacherProfile = await loadClassroomTeacherProfile(context.adminDb, context.workspaceId);
    const { systemPrompt: reviewSystem, userPrompt: reviewUser } = buildAdaptiveClassroomReviewPrompts({
      profile: teacherProfile,
      lessonTitle,
      subject,
      className,
      durationSec,
      asrSource,
      acoustics,
      stages,
      checklist,
      boardSnaps,
      transcript,
    });

    const callReviewModel = async (targetModel: string, timeoutMs: number): Promise<Response | null> => {
      try {
        return await fetch(`${llmCfg.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "EduPi-Cloud-Runtime/2.0",
            Authorization: `Bearer ${llmCfg.apiKey}`,
          },
          body: JSON.stringify({
            model: targetModel,
            messages: [
              { role: "system", content: reviewSystem },
              { role: "user", content: reviewUser },
            ],
            max_tokens: 1400,
            temperature: 0.35,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return null;
      }
    };

    const reviewModels =
      llmCfg.modelId === "group/coding-free" && llmCfg.fallbackModelId && llmCfg.fallbackModelId !== llmCfg.modelId
        ? [
            { model: llmCfg.fallbackModelId, timeoutMs: 36_000 },
            { model: llmCfg.modelId, timeoutMs: 20_000 },
          ]
        : [
            { model: llmCfg.modelId, timeoutMs: 32_000 },
            ...(llmCfg.fallbackModelId && llmCfg.fallbackModelId !== llmCfg.modelId
              ? [{ model: llmCfg.fallbackModelId, timeoutMs: 22_000 }]
              : []),
          ];

    let llmResp: Response | null = null;
    for (const candidate of reviewModels) {
      llmResp = await callReviewModel(candidate.model, candidate.timeoutMs);
      if (llmResp && llmResp.ok) break;
    }
    if (!llmResp || !llmResp.ok) {
      const errTxt = llmResp ? await llmResp.text().catch(() => "") : "upstream timeout";
      throw new ApiError(502, "review_llm_failed", `生成课堂复盘失败 (HTTP ${llmResp?.status ?? "timeout"}): ${errTxt.slice(0, 120)}`);
    }
    const llmData = (await llmResp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const rawReviewText = (llmData.choices?.[0]?.message?.content || "").trim();
    const adaptive = parseAdaptiveReviewLlmOutput(rawReviewText, teacherProfile);
    const reviewMarkdown = adaptive.review_markdown;
    const todayDate = new Date().toISOString().slice(0, 10);
    const recordedIso = new Date().toISOString();
    const obsidianMarkdown = [
      "---",
      "type: classroom-recording-review",
      `adaptation_stage: "${teacherProfile.stage}"`,
      `lesson_index: ${teacherProfile.recorded_sessions_count + 1}`,
      "needs_teacher_confirmation: true",
      `lesson_title: "${lessonTitle.replace(/"/g, "'")}"`,
      `class_name: "${className.replace(/"/g, "'")}"`,
      `subject: "${subject.replace(/"/g, "'")}"`,
      `recorded_at: "${recordedIso}"`,
      `audio_duration_sec: ${durationSec}`,
      `asr_source: "${asrSource}"`,
      `auto_delete_audio_days: ${autoDeleteDays}`,
      "privacy: teacher_internal",
      "tags: [课堂复盘, 自适应观察, EduPi]",
      "---",
      "",
      `# 课堂复盘：[[${lessonTitle}]]（${className}）`,
      "",
      reviewMarkdown,
    ].join("\n");

    // Persist directly into Core Lesson Reflection lifecycle!
    let reflectionId: string | null = null;
    try {
      const reg = await mutateCoreReflection({
        adminDb: context.adminDb,
        workspaceId: context.workspaceId,
        userId: context.user.id,
        op: "register",
        lessonTitle,
        className,
        subject,
        lessonDate: todayDate,
      });
      if (reg.ok && reg.reflection?.reflection_id) {
        reflectionId = reg.reflection.reflection_id;
        await mutateCoreReflection({
          adminDb: context.adminDb,
          workspaceId: context.workspaceId,
          userId: context.user.id,
          op: "capture_completion",
          reflectionId,
          completionStatus: "completed",
          completionNote: `课堂实录 ${Math.floor(durationSec / 60)}分${durationSec % 60}秒（${adaptive.narrative_summary.slice(0, 60)}）`,
        });
        await mutateCoreReflection({
          adminDb: context.adminDb,
          workspaceId: context.workspaceId,
          userId: context.user.id,
          op: "capture_content",
          reflectionId,
          reflectionContent: reviewMarkdown.slice(0, 3900),
          nextAdjustments: checklist
            .filter((c) => !c?.covered)
            .map((c) => `下节补核：${String(c?.text || "")}`)
            .filter(Boolean)
            .slice(0, 5),
        });
      }
    } catch {
      // non-fatal if reflection persistence fails
    }

    // Also save durable artifact so it shows up in Home/Tasks/Materials immediately
    let artifactId: string | null = null;
    try {
      const candidateArtId = `art-cls-${crypto.randomUUID().slice(0, 8)}`;
      const { error: artErr } = await context.adminDb.from("artifacts").upsert(
        {
          workspace_id: context.workspaceId,
          artifact_id: candidateArtId,
          title: `课堂复盘：${lessonTitle}（${className}）`,
          relative_path: `artifacts/${candidateArtId}.md`,
          origin: "preparation",
          access: "editable",
          size_bytes: new TextEncoder().encode(obsidianMarkdown).byteLength,
          revision: 1,
          artifact: {
            content: obsidianMarkdown,
            markdown: reviewMarkdown,
            obsidian_markdown: obsidianMarkdown,
            narrative_summary: adaptive.narrative_summary,
            signal_cards: adaptive.signal_cards,
            adaptation_stage: teacherProfile.stage,
            format: "markdown",
            source: "classroom_review",
            duration_sec: durationSec,
            acoustics,
            reflection_id: reflectionId,
            privacy: "teacher_internal",
          },
          external_send: false,
          updated_at: recordedIso,
        },
        { onConflict: "workspace_id,artifact_id" },
      );
      if (!artErr) artifactId = candidateArtId;
    } catch {
      artifactId = null;
    }

    // Merge newly proposed dimensions into teacher adaptive profile so future opens remember them
    if (adaptive.proposed_adaptations.length > 0) {
      try {
        const mergedProposed = [
          ...teacherProfile.proposed_dimensions.filter(
            (p) => !adaptive.proposed_adaptations.some((n) => n.key === p.key),
          ),
          ...adaptive.proposed_adaptations,
        ].slice(0, 4);
        await saveClassroomTeacherProfileMeta(context.adminDb, context.workspaceId, context.user.id, {
          adopted_dimensions: teacherProfile.adopted_dimensions,
          dismissed_keys: teacherProfile.dismissed_keys,
          proposed_dimensions: mergedProposed,
        });
      } catch {
        // non-fatal
      }
    }

    const updatedProfile = await loadClassroomTeacherProfile(context.adminDb, context.workspaceId);

    // Persist finished review & transcript back to edupi.classroom_recordings so history ALWAYS reflects the latest analysis!
    const linkedRecordingId = text(body.recording_id, 120);
    const linkedLocalSessionId = text(body.local_session_id, 160);
    let persistedRecordingId: string | null = linkedRecordingId || null;
    if (linkedRecordingId || linkedLocalSessionId) {
      try {
        const updatePayload = {
          lesson_title: lessonTitle,
          subject,
          class_name: className,
          duration_sec: durationSec,
          transcript,
          asr_source: asrSource,
          acoustics,
          board_snaps: boardSnaps,
          review_status: "reviewed",
          review_error: null,
          review_artifact_id: artifactId,
          review_markdown: reviewMarkdown,
          obsidian_markdown: obsidianMarkdown,
          narrative_summary: adaptive.narrative_summary,
          signal_cards: adaptive.signal_cards,
          proposed_adaptations: adaptive.proposed_adaptations,
          external_send: false,
        };
        if (linkedRecordingId) {
          await context.adminDb
            .from("classroom_recordings")
            .update(updatePayload)
            .eq("workspace_id", context.workspaceId)
            .eq("recording_id", linkedRecordingId);
        } else if (linkedLocalSessionId) {
          const { data: upRec } = await context.adminDb
            .from("classroom_recordings")
            .upsert(
              {
                workspace_id: context.workspaceId,
                local_session_id: linkedLocalSessionId,
                recorded_at: recordedIso,
                ...updatePayload,
              },
              { onConflict: "workspace_id,local_session_id" },
            )
            .select("recording_id")
            .single();
          if (upRec?.recording_id) persistedRecordingId = String(upRec.recording_id);
        }
      } catch {
        // non-fatal
      }
    }

    // M90 Part B: Passively extract student knowledge & interaction evidence from classroom review/transcript
    let graphSyncedEvents = 0;
    try {
      const { data: rosterRows } = await context.adminDb
        .from("student_profiles")
        .select("student_id,name,class_name")
        .eq("workspace_id", context.workspaceId)
        .is("deleted_at", null)
        .limit(200);
      const roster = Array.isArray(rosterRows) ? rosterRows : [];
      if (roster.length > 0) {
        const combinedText = [adaptive.narrative_summary, reviewMarkdown, transcript.slice(0, 12_000)]
          .filter(Boolean)
          .join("\n");
        const extracted = extractPassiveGraphRecordsFromText({
          text: combinedText,
          roster,
          sourceKind: "recording",
          sourceRef: persistedRecordingId || linkedLocalSessionId || recordedIso,
          observedOn: recordedIso.slice(0, 10),
          defaultTopic: lessonTitle,
        });
        if (extracted.length > 0) {
          const persisted = await persistPassiveGraphExtractions({
            adminDb: context.adminDb,
            workspaceId: context.workspaceId,
            records: extracted,
          });
          graphSyncedEvents = persisted.inserted_events;
        }
      }
    } catch {
      // Passive graph sync is strictly best-effort and never blocks post-class review
    }

    // M125 (P2): Dispatch silent post-ingest event to feed L5 signal inbox & stage tonight's draft
    await dispatchPostIngestEvent({
      adminDb: context.adminDb,
      workspaceId: context.workspaceId,
      event: {
        eventKind: "classroom_recording_reviewed",
        refId: persistedRecordingId || linkedLocalSessionId || recordedIso,
        title: lessonTitle,
        summary: adaptive.narrative_summary || reviewMarkdown.slice(0, 220),
        className,
        subject,
        meta: { artifact_id: artifactId, graph_synced_events: graphSyncedEvents },
      },
    }).catch(() => {});

    return json({
      ok: true,
      recording_id: persistedRecordingId,
      review_markdown: reviewMarkdown,
      obsidian_markdown: obsidianMarkdown,
      narrative_summary: adaptive.narrative_summary,
      signal_cards: adaptive.signal_cards,
      proposed_adaptations: adaptive.proposed_adaptations,
      profile: updatedProfile,
      reflection_id: reflectionId,
      artifact_id: artifactId,
      asr_source: asrSource,
      transcript_chars: transcript.length,
      graph_synced_events: graphSyncedEvents,
      tokens_used: llmData.usage?.total_tokens ?? null,
      privacy: "teacher_internal",
      external_send: false,
    });
  }

  return null;
}
