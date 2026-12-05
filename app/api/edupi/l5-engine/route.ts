import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import { captureEducationWriteScope } from "@/lib/edupi-cloud-request-scope";
import { AUTONOMY_NO_STORE_HEADERS } from "@/lib/edupi-core-autonomy";
import { isL5EngineApiRequestAllowed } from "@/lib/edupi-l5-api-auth";
import {
  buildSanitizedL5QuestionBankContext,
  ensureEduPiL5DaemonTarget,
  resolveAutoSupervisedL5Config,
} from "@/lib/edupi-l5-daemon-supervisor";
import {
  emptyOfflineL5Inbox,
  fetchL5EngineArtifact,
  fetchL5EngineInbox,
  fetchL5EngineTrace,
  L5_ARTIFACT_FILENAME_RE,
  l5ArtifactContentType,
  postL5EngineAction,
  type L5EngineInboxSnapshot,
  type L5QuestionBankContext,
  type L5QuestionBankHint,
  type L5QuestionBankProviderId,
  type L5QuestionBankProviderStatus,
} from "@/lib/edupi-l5-engine-client";
import {
  issueTaskBoardCommand,
  taskBoardContentHash,
  type TaskBoardCommand,
} from "@/lib/edupi-task-board-command";
import { registerApprovedL5TaskArtifacts } from "@/lib/edupi-l5-task-link";
import { hasJsonContentType } from "@/lib/request-security";

export const dynamic = "force-dynamic";

const ALLOWED_DECISIONS = new Set(["approve", "modify", "dismiss"]);
const ALLOWED_PERCEPTION_SOURCES = new Set([
  "zhixue_score_alert",
  "academic_portal_notice",
  "im_message",
  "web_intel_alert",
]);
const ALLOWED_DELIVERABLE_CATEGORIES = new Set([
  "parent_meeting_pack",
  "admin_followup_table",
  "exam_prep_review",
  "lesson_prep",
  "parent_dm_reply",
  "weekly_class_brief",
]);
const ALLOWED_MEMORY_SCOPES = new Set(["global", ...ALLOWED_DELIVERABLE_CATEGORIES]);
const ALLOWED_PREF_KINDS = new Set([
  "feedback_note",
  "tone",
  "structure_style",
  "max_parent_outline_bullets",
  "max_dm_reply_chars",
  "forbidden_phrase",
  "preferred_angle",
  "suppress_exam_suggestions_friday_afternoon",
]);
const ALLOWED_TONES = new Set([
  "balanced",
  "warm_encouraging",
  "direct_concise",
  "structured_formal",
]);
const ALLOWED_STRUCTURE_STYLES = new Set([
  "balanced",
  "conclusion_first",
  "evidence_first",
  "action_checklist",
]);
const ALLOWED_PREF_DELETE_KEYS = new Set([
  "forbidden_phrase",
  "preferred_angle",
  "tone_style",
  "structure_style",
  "max_parent_outline_bullets",
  "max_dm_reply_chars",
  "suppress_exam_suggestions_friday_afternoon",
  "dismissed_category",
  "raw_feedback_note",
]);
const VALUE_REQUIRED_DELETE_KEYS = new Set([
  "forbidden_phrase",
  "preferred_angle",
  "dismissed_category",
  "raw_feedback_note",
]);

function parseStrictSafeInt(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

function optString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

const ALLOWED_QB_PROVIDER_IDS = new Set<L5QuestionBankProviderId>(["jyeoo", "yoyoai", "21cnjy"]);

function sanitizeQuestionBankContextInput(raw: unknown): L5QuestionBankContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const providers: L5QuestionBankProviderStatus[] = [];
  if (obj.providers !== undefined) {
    if (!Array.isArray(obj.providers) || obj.providers.length > 4) return null;
    for (const item of obj.providers) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const p = item as Record<string, unknown>;
      const id = typeof p.id === "string" ? p.id.trim() : "";
      if (!ALLOWED_QB_PROVIDER_IDS.has(id as L5QuestionBankProviderId)) return null;
      if (typeof p.label !== "string" || !p.label.trim() || p.label.trim().length > 48) return null;
      if (typeof p.connected !== "boolean") return null;
      const statusText = optString(p.statusText, 80);
      providers.push({
        id: id as L5QuestionBankProviderId,
        label: p.label.trim(),
        connected: p.connected,
        ...(statusText ? { statusText } : {}),
      });
    }
  }
  const candidateHints: L5QuestionBankHint[] = [];
  if (obj.candidateHints !== undefined) {
    if (!Array.isArray(obj.candidateHints) || obj.candidateHints.length > 12) return null;
    for (const item of obj.candidateHints) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const h = item as Record<string, unknown>;
      const providerId = typeof h.providerId === "string" ? h.providerId.trim() : "";
      if (!ALLOWED_QB_PROVIDER_IDS.has(providerId as L5QuestionBankProviderId)) return null;
      const topic = typeof h.topic === "string" ? h.topic.trim() : "";
      const title = typeof h.title === "string" ? h.title.trim() : "";
      if (!topic || topic.length > 64 || !title || title.length > 160) return null;
      const difficulty = optString(h.difficulty, 32);
      const sourceId = optString(h.sourceId, 64);
      candidateHints.push({
        providerId: providerId as L5QuestionBankProviderId,
        topic,
        title,
        ...(difficulty ? { difficulty } : {}),
        ...(sourceId ? { sourceId } : {}),
      });
    }
  }
  return { providers, candidateHints };
}

function buildContentDispositionAttachment(fileName: string): string {
  const lower = fileName.toLowerCase();
  const ext = lower.endsWith(".md")
    ? "md"
    : lower.endsWith(".pptx")
      ? "pptx"
      : lower.endsWith(".xlsx")
        ? "xlsx"
        : "docx";
  const asciiFallback = /^[\x20-\x7e]+$/.test(fileName) && !/["\\;]/.test(fileName)
    ? fileName
    : `edupi-l5-ready-pack.${ext}`;
  const encoded = encodeURIComponent(fileName).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function sanitizeArtifactPath(
  candidate: string | null | undefined,
  expectedExt: ".docx" | ".pptx" | ".xlsx" | ".md",
  allowedReadyPacksDir: string | null
): string | null {
  if (typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.includes("\0")) return null;
  const base = path.basename(trimmed);
  if (!L5_ARTIFACT_FILENAME_RE.test(base) || !base.endsWith(expectedExt) || base.includes("..")) {
    return null;
  }
  if (allowedReadyPacksDir) {
    const resolvedDir = path.resolve(allowedReadyPacksDir);
    const resolvedTarget = path.resolve(trimmed);
    if (path.dirname(resolvedTarget) !== resolvedDir) return null;
    try {
      const stat = fs.lstatSync(resolvedTarget);
      if (stat.isSymbolicLink() || !stat.isFile()) return null;
    } catch {
      return null;
    }
    return resolvedTarget;
  }
  // In non-supervised external_url mode, return basename only so browser download works via
  // `/api/edupi/l5-engine?artifact=...` while Tauri `open_path` refuses arbitrary external paths.
  return base;
}

function sanitizeInboxArtifacts(
  inbox: L5EngineInboxSnapshot,
  allowedReadyPacksDir: string | null
): L5EngineInboxSnapshot {
  return {
    ...inbox,
    pendingApprovals: inbox.pendingApprovals.map((item) =>
      item.suspendPayload
        ? {
            ...item,
            suspendPayload: {
              ...item.suspendPayload,
              readyPackDocxPath: sanitizeArtifactPath(
                item.suspendPayload.readyPackDocxPath,
                ".docx",
                allowedReadyPacksDir
              ),
              readyPackPptxPath: sanitizeArtifactPath(
                item.suspendPayload.readyPackPptxPath,
                ".pptx",
                allowedReadyPacksDir
              ),
              readyPackXlsxPath: sanitizeArtifactPath(
                item.suspendPayload.readyPackXlsxPath,
                ".xlsx",
                allowedReadyPacksDir
              ),
              readyPackMarkdownPath: sanitizeArtifactPath(
                item.suspendPayload.readyPackMarkdownPath,
                ".md",
                allowedReadyPacksDir
              ),
            },
          }
        : item
    ),
    recentCompleted: inbox.recentCompleted.map((item) =>
      item.output
        ? {
            ...item,
            output: {
              ...item.output,
              readyPackDocxPath: sanitizeArtifactPath(
                item.output.readyPackDocxPath,
                ".docx",
                allowedReadyPacksDir
              ),
              readyPackPptxPath: sanitizeArtifactPath(
                item.output.readyPackPptxPath,
                ".pptx",
                allowedReadyPacksDir
              ),
              readyPackXlsxPath: sanitizeArtifactPath(
                item.output.readyPackXlsxPath,
                ".xlsx",
                allowedReadyPacksDir
              ),
              readyPackMarkdownPath: sanitizeArtifactPath(
                item.output.readyPackMarkdownPath,
                ".md",
                allowedReadyPacksDir
              ),
            },
          }
        : item
    ),
  };
}

function deterministicUuidForL5Run(runId: string): string {
  const bytes = crypto.createHash("sha256").update(`edupi-l5-approve:${runId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4 shape
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function sanitizeOptionalDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === trimmed
    ? trimmed
    : null;
}

function allowedReadyPacksDirForCurrentConfig(): string | null {
  const resolved = resolveAutoSupervisedL5Config();
  return resolved.mode === "supervised" ? path.join(resolved.stateDir, "ready-packs") : null;
}

export async function GET(request: Request) {
  if (!isL5EngineApiRequestAllowed(request)) {
    return NextResponse.json(
      { ok: false, error: "禁止访问", external_send: false, fact_write: false },
      { status: 403, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }

  try {
    const url = new URL(request.url);
    const target = await ensureEduPiL5DaemonTarget();
    if (url.searchParams.get("wake") === "1") {
      return NextResponse.json(
        {
          ok: true,
          woke: true,
          connected: Boolean(target),
          external_send: false,
          fact_write: false,
        },
        { headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }
    if (!target) {
      return NextResponse.json(emptyOfflineL5Inbox(), { headers: AUTONOMY_NO_STORE_HEADERS });
    }
    const clientOpts = {
      signal: request.signal,
      baseUrl: target.baseUrl,
      authToken: target.authToken,
    };

    const artifactName = optString(url.searchParams.get("artifact"), 180);
    if (artifactName) {
      if (!L5_ARTIFACT_FILENAME_RE.test(artifactName) || artifactName.includes("..")) {
        return NextResponse.json(
          { ok: false, error: "无效的成品文件名", external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const artifact = await fetchL5EngineArtifact(artifactName, clientOpts);
      if (!artifact.ok || !artifact.bytes) {
        return NextResponse.json(
          { ok: false, error: artifact.error || "成品文件不存在", external_send: false, fact_write: false },
          { status: artifact.status || 404, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const download = url.searchParams.get("download") === "1";
      const headers = new Headers(AUTONOMY_NO_STORE_HEADERS);
      headers.set("Content-Type", l5ArtifactContentType(artifact.fileName || artifactName));
      headers.set("X-Content-Type-Options", "nosniff");
      if (download) {
        headers.set(
          "Content-Disposition",
          buildContentDispositionAttachment(artifact.fileName || artifactName)
        );
      }
      return new NextResponse(Buffer.from(artifact.bytes), { status: 200, headers });
    }

    const traceId = optString(url.searchParams.get("traceId"), 120);
    if (traceId) {
      const traceRes = await fetchL5EngineTrace(traceId, clientOpts);
      return NextResponse.json(
        { ...traceRes, external_send: false, fact_write: false },
        { status: traceRes.ok ? 200 : 404, headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }

    const resolved = resolveAutoSupervisedL5Config();
    const allowedReadyPacksDir =
      resolved.mode === "supervised" ? path.join(resolved.stateDir, "ready-packs") : null;
    const inbox = await fetchL5EngineInbox(clientOpts);
    return NextResponse.json(sanitizeInboxArtifacts(inbox, allowedReadyPacksDir), {
      headers: AUTONOMY_NO_STORE_HEADERS,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        connected: false,
        error: err instanceof Error ? err.message : "读取 L5 备货收件箱失败",
        external_send: false,
        fact_write: false,
      },
      { status: 500, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  if (!isL5EngineApiRequestAllowed(request)) {
    return NextResponse.json(
      { ok: false, error: "禁止访问", external_send: false, fact_write: false },
      { status: 403, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json(
      { ok: false, error: "请求格式必须为 JSON", external_send: false, fact_write: false },
      { status: 415, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await parseJsonWithinLimit(request, 256 * 1024);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: "无效的请求体", external_send: false, fact_write: false },
        { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "无法解析 JSON 请求体", external_send: false, fact_write: false },
      { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }

  const action = optString(body.action, 40);

  try {
    const target = await ensureEduPiL5DaemonTarget();
    if (!target) {
      return NextResponse.json(
        { ok: false, error: "L5 引擎服务暂不可用", external_send: false, fact_write: false },
        { status: 503, headers: AUTONOMY_NO_STORE_HEADERS }
      );
    }
    const clientOpts = {
      signal: request.signal,
      baseUrl: target.baseUrl,
      authToken: target.authToken,
    };

    if (action === "approve") {
      const runId = optString(body.runId, 160);
      const decision = optString(body.decision, 24);
      if (!runId || !decision || !ALLOWED_DECISIONS.has(decision)) {
        return NextResponse.json(
          {
            ok: false,
            error: "需要有效的 runId 与 decision（approve/modify/dismiss）",
            external_send: false,
            fact_write: false,
          },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const feedback = optString(body.feedback, 1000) ?? "";
      const dismissedCategory = optString(body.dismissedCategory, 80);
      const rewrite = typeof body.rewrite === "boolean" ? body.rewrite : undefined;
      const renderDocx = typeof body.renderDocx === "boolean" ? body.renderDocx : undefined;
      const result = await postL5EngineAction(
        "/approve",
        {
          runId,
          decision,
          feedback,
          ...(dismissedCategory ? { dismissedCategory } : {}),
          ...(rewrite !== undefined ? { rewrite } : {}),
          ...(renderDocx !== undefined ? { renderDocx } : {}),
        },
        clientOpts
      );
      const allowedDir = allowedReadyPacksDirForCurrentConfig();
      const responseBody: Record<string, unknown> = { ...result.body };
      const rewritten =
        responseBody.rewrittenRun &&
        typeof responseBody.rewrittenRun === "object" &&
        !Array.isArray(responseBody.rewrittenRun)
          ? (responseBody.rewrittenRun as Record<string, unknown>)
          : null;
      if (rewritten?.suspendPayload && typeof rewritten.suspendPayload === "object") {
        const sp = rewritten.suspendPayload as Record<string, unknown>;
        responseBody.rewrittenRun = {
          ...rewritten,
          suspendPayload: {
            ...sp,
            readyPackDocxPath: sanitizeArtifactPath(
              sp.readyPackDocxPath as string | null | undefined,
              ".docx",
              allowedDir
            ),
            readyPackPptxPath: sanitizeArtifactPath(
              sp.readyPackPptxPath as string | null | undefined,
              ".pptx",
              allowedDir
            ),
            readyPackXlsxPath: sanitizeArtifactPath(
              sp.readyPackXlsxPath as string | null | undefined,
              ".xlsx",
              allowedDir
            ),
            readyPackMarkdownPath: sanitizeArtifactPath(
              sp.readyPackMarkdownPath as string | null | undefined,
              ".md",
              allowedDir
            ),
          },
        };
      }
      if (responseBody.output && typeof responseBody.output === "object" && !Array.isArray(responseBody.output)) {
        const outRec = responseBody.output as Record<string, unknown>;
        responseBody.output = {
          ...outRec,
          ...(outRec.readyPackDocxPath !== undefined
            ? {
                readyPackDocxPath: sanitizeArtifactPath(
                  outRec.readyPackDocxPath as string | null | undefined,
                  ".docx",
                  allowedDir
                ),
              }
            : {}),
          ...(outRec.readyPackPptxPath !== undefined
            ? {
                readyPackPptxPath: sanitizeArtifactPath(
                  outRec.readyPackPptxPath as string | null | undefined,
                  ".pptx",
                  allowedDir
                ),
              }
            : {}),
          ...(outRec.readyPackXlsxPath !== undefined
            ? {
                readyPackXlsxPath: sanitizeArtifactPath(
                  outRec.readyPackXlsxPath as string | null | undefined,
                  ".xlsx",
                  allowedDir
                ),
              }
            : {}),
          ...(outRec.readyPackMarkdownPath !== undefined
            ? {
                readyPackMarkdownPath: sanitizeArtifactPath(
                  outRec.readyPackMarkdownPath as string | null | undefined,
                  ".md",
                  allowedDir
                ),
              }
            : {}),
        };
      }

      // Optional workspace commit on teacher approval: strictly routed through Desktop's
      // authoritative local Core single-writer task command (L5 daemon itself stays fact_write=false).
      if (decision === "approve" && result.status === 200 && body.createTask === true) {
        try {
          const scope = await captureEducationWriteScope(request);
          if (scope.mode === "cloud") {
            responseBody.linkedTask = null;
            responseBody.linkedTaskError = "云端工作区暂不自动回挂本地 L5 成品任务";
          } else {
            const clientUuid = deterministicUuidForL5Run(runId);
            const taskId = `teacher-task-${clientUuid}`;
            const rawTitle = optString(body.taskTitle, 200) || "已采纳的 L5 主动备货材料";
            const dueDate = sanitizeOptionalDate(body.dueDate);
            const outObj =
              responseBody.output && typeof responseBody.output === "object"
                ? (responseBody.output as Record<string, unknown>)
                : null;
            const docxName =
              typeof outObj?.readyPackDocxPath === "string"
                ? path.basename(outObj.readyPackDocxPath)
                : "";
            const pptxName =
              typeof outObj?.readyPackPptxPath === "string"
                ? path.basename(outObj.readyPackPptxPath)
                : "";
            const xlsxName =
              typeof outObj?.readyPackXlsxPath === "string"
                ? path.basename(outObj.readyPackXlsxPath)
                : "";
            const mdName =
              typeof outObj?.readyPackMarkdownPath === "string"
                ? path.basename(outObj.readyPackMarkdownPath)
                : "";
            const noteParts = [
              `来源：L5 主动就绪收件箱采纳（runId: ${runId}，external_send=false）`,
              ...(docxName ? [`Word 成品：${docxName}`] : []),
              ...(pptxName ? [`PPT 演示稿：${pptxName}`] : []),
              ...(xlsxName ? [`Excel 公式表：${xlsxName}`] : []),
              ...(mdName ? [`Markdown 预览：${mdName}`] : []),
              ...(optString(body.taskNote, 500) ? [optString(body.taskNote, 500)!] : []),
            ];
            const task = {
              task_id: taskId,
              title: rawTitle,
              due_date: dueDate,
              note: noteParts.join("\n").slice(0, 1000),
              preparation_source: null,
            };
            const sourceId = `desktop-task-create-${clientUuid}`;
            const command = {
              command_type: "create_task",
              source: {
                source_id: sourceId,
                source_kind: "teacher_message",
                source_hash: taskBoardContentHash(task),
                evidence_ids: [`evidence-${sourceId}`],
              },
              task,
            } as TaskBoardCommand;
            const cmdRes = await issueTaskBoardCommand(command, {
              envelopeOptions: { idempotencyKey: `create-${clientUuid}` },
            });
            const artifactReg = await registerApprovedL5TaskArtifacts({
              taskId,
              clientUuid,
              artifactNames: [docxName, pptxName, xlsxName, mdName].filter(Boolean),
              clientOpts,
            }).catch((regErr) => ({
              artifacts: [],
              warnings: [regErr instanceof Error ? regErr.message : "产物关联暂不可用"],
            }));
            responseBody.linkedTask = {
              taskId,
              title: rawTitle,
              replayed: Boolean(cmdRes.replayed),
              artifacts: artifactReg.artifacts,
              ...(artifactReg.warnings.length > 0
                ? { artifactWarning: artifactReg.warnings.join("；") }
                : {}),
            };
          }
        } catch (linkErr) {
          responseBody.linkedTask = null;
          responseBody.linkedTaskError =
            linkErr instanceof Error ? linkErr.message : "任务回挂暂不可用";
        }
      }

      return NextResponse.json(responseBody, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "run_cycle") {
      const payload: Record<string, unknown> = {};
      const runTag = optString(body.runTag, 80);
      const nowIso = optString(body.nowIso, 48);
      if (runTag) payload.runTag = runTag;
      if (nowIso) payload.nowIso = nowIso;
      if (typeof body.renderDocx === "boolean") payload.renderDocx = body.renderDocx;
      if (body.questionBankContext !== undefined) {
        const sanitizedQb = sanitizeQuestionBankContextInput(body.questionBankContext);
        if (!sanitizedQb) {
          return NextResponse.json(
            {
              ok: false,
              error: "无效的题库只读上下文（仅允许 jyeoo/yoyoai/21cnjy 且不含密钥）",
              external_send: false,
              fact_write: false,
            },
            { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
        payload.questionBankContext = sanitizedQb;
      } else {
        const resolvedCfg = resolveAutoSupervisedL5Config();
        if (resolvedCfg.mode === "supervised" && resolvedCfg.dataRoot) {
          const autoQb = buildSanitizedL5QuestionBankContext(resolvedCfg.dataRoot);
          if (autoQb && autoQb.providers.some((p) => p.connected)) {
            payload.questionBankContext = autoQb;
          }
        }
      }
      const result = await postL5EngineAction("/cycle", payload, clientOpts);
      const allowedDir = allowedReadyPacksDirForCurrentConfig();
      const cycleBody: Record<string, unknown> = { ...result.body };
      if (
        cycleBody.suspendPayload &&
        typeof cycleBody.suspendPayload === "object" &&
        !Array.isArray(cycleBody.suspendPayload)
      ) {
        const sp = cycleBody.suspendPayload as Record<string, unknown>;
        cycleBody.suspendPayload = {
          ...sp,
          readyPackDocxPath: sanitizeArtifactPath(
            sp.readyPackDocxPath as string | null | undefined,
            ".docx",
            allowedDir
          ),
          readyPackPptxPath: sanitizeArtifactPath(
            sp.readyPackPptxPath as string | null | undefined,
            ".pptx",
            allowedDir
          ),
          readyPackXlsxPath: sanitizeArtifactPath(
            sp.readyPackXlsxPath as string | null | undefined,
            ".xlsx",
            allowedDir
          ),
          readyPackMarkdownPath: sanitizeArtifactPath(
            sp.readyPackMarkdownPath as string | null | undefined,
            ".md",
            allowedDir
          ),
        };
      }
      return NextResponse.json(cycleBody, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    if (action === "manage_preference") {
      const operation = optString(body.operation, 32);
      const badReq = (error: string) =>
        NextResponse.json(
          { ok: false, error, external_send: false, fact_write: false },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );

      if (operation === "upsert") {
        const kind = optString(body.kind, 64);
        if (!kind || !ALLOWED_PREF_KINDS.has(kind)) {
          return badReq("不支持的偏好类型");
        }
        if (body.scope !== undefined && body.scope !== null && typeof body.scope !== "string") {
          return badReq("不支持的偏好作用域");
        }
        const scope = optString(body.scope, 48);
        if (scope && !ALLOWED_MEMORY_SCOPES.has(scope)) {
          return badReq("不支持的偏好作用域");
        }
        if (body.note !== undefined && body.note !== null && typeof body.note !== "string") {
          return badReq("偏好备注必须为文本");
        }
        const rawNote = typeof body.note === "string" ? body.note.trim() : "";
        if (rawNote.length > 400) {
          return badReq("偏好备注长度不能超过 400 字");
        }
        let value: string | number | boolean | null | undefined;
        if (kind === "feedback_note") {
          if (!rawNote && body.value !== undefined && typeof body.value !== "string") {
            return badReq("请输入 2～400 字的偏好说明");
          }
          const text = rawNote || (typeof body.value === "string" ? body.value.trim() : "");
          if (text.length < 2 || text.length > 400) {
            return badReq("请输入 2～400 字的偏好说明");
          }
          value = text;
        } else if (kind === "tone") {
          const t = optString(body.value, 40);
          if (!t || !ALLOWED_TONES.has(t)) return badReq("无效的语气偏好");
          value = t;
        } else if (kind === "structure_style") {
          const s = optString(body.value, 40);
          if (!s || !ALLOWED_STRUCTURE_STYLES.has(s)) return badReq("无效的结构偏好");
          value = s;
        } else if (kind === "max_parent_outline_bullets") {
          if (body.value === null || body.value === "") {
            value = null;
          } else {
            const n = parseStrictSafeInt(body.value);
            if (n === null || n < 1 || n > 10) {
              return badReq("分生提纲要点上限需为 1～10 的整数");
            }
            value = n;
          }
        } else if (kind === "max_dm_reply_chars") {
          if (body.value === null || body.value === "") {
            value = null;
          } else {
            const n = parseStrictSafeInt(body.value);
            if (n === null || n < 60 || n > 500) {
              return badReq("私信回复字数上限需为 60～500 的整数");
            }
            value = n;
          }
        } else if (kind === "forbidden_phrase") {
          const phrase = typeof body.value === "string" ? body.value.trim() : "";
          if (phrase.length < 2 || phrase.length > 24) {
            return badReq("禁用词长度需为 2～24 字");
          }
          value = phrase;
        } else if (kind === "preferred_angle") {
          const angle = typeof body.value === "string" ? body.value.trim() : "";
          if (angle.length < 2 || angle.length > 60) {
            return badReq("常用切入点长度需为 2～60 字");
          }
          value = angle;
        } else if (kind === "suppress_exam_suggestions_friday_afternoon") {
          if (typeof body.value !== "boolean") {
            return badReq("周五下午测验静默开关需为布尔值");
          }
          value = body.value;
        }

        const result = await postL5EngineAction(
          "/preferences",
          {
            action: "upsert",
            kind,
            ...(value !== undefined ? { value } : {}),
            ...(scope ? { scope } : {}),
            ...(rawNote ? { note: rawNote } : {}),
          },
          clientOpts
        );
        return NextResponse.json(result.body, {
          status: result.status,
          headers: AUTONOMY_NO_STORE_HEADERS,
        });
      }

      if (operation === "delete") {
        const hasMemoryId = body.memoryId !== undefined && body.memoryId !== null;
        if (body.prefKey !== undefined && body.prefKey !== null && typeof body.prefKey !== "string") {
          return badReq("无效的偏好键");
        }
        if (
          body.prefValue !== undefined &&
          body.prefValue !== null &&
          typeof body.prefValue !== "string"
        ) {
          return badReq("偏好值必须为文本");
        }
        const prefKey = optString(body.prefKey, 64);
        const prefValue = optString(body.prefValue, 400);
        if (prefValue && !prefKey) {
          return badReq("指定偏好值时必须提供偏好键");
        }
        if (!hasMemoryId && !prefKey) {
          return badReq("需要指定待删除的记忆 ID 或偏好项");
        }
        let memoryId: number | undefined;
        if (hasMemoryId) {
          const parsedId = parseStrictSafeInt(body.memoryId);
          if (parsedId === null || parsedId <= 0) {
            return badReq("无效的记忆 ID");
          }
          memoryId = parsedId;
        }
        if (prefKey) {
          if (!ALLOWED_PREF_DELETE_KEYS.has(prefKey)) {
            return badReq("不支持删除该偏好键");
          }
          if (VALUE_REQUIRED_DELETE_KEYS.has(prefKey) && !prefValue) {
            return badReq("删除该偏好项时必须提供具体值");
          }
        }
        const result = await postL5EngineAction(
          "/preferences",
          {
            action: "delete",
            ...(memoryId !== undefined ? { memoryId } : {}),
            ...(prefKey ? { prefKey } : {}),
            ...(prefValue ? { prefValue } : {}),
          },
          clientOpts
        );
        return NextResponse.json(result.body, {
          status: result.status,
          headers: AUTONOMY_NO_STORE_HEADERS,
        });
      }

      if (operation === "restore_category") {
        // Allow both canonical Wave C categories and previously persisted legacy identifiers
        // (e.g. "parent_meeting", "exam_prep"); daemon validates against known + stored dismissals.
        const category = optString(body.category, 80);
        if (!category || !/^[a-zA-Z0-9_:-]{1,80}$/.test(category)) {
          return badReq("无效的待恢复类别");
        }
        const result = await postL5EngineAction(
          "/preferences",
          { action: "restore_category", category },
          clientOpts
        );
        return NextResponse.json(result.body, {
          status: result.status,
          headers: AUTONOMY_NO_STORE_HEADERS,
        });
      }

      return badReq("不支持的偏好操作（upsert/delete/restore_category）");
    }

    if (action === "ingest_perception") {
      const triggerCruise =
        typeof body.triggerCruise === "boolean" ? body.triggerCruise : undefined;
      if (Array.isArray(body.events)) {
        if (body.events.length === 0 || body.events.length > 50) {
          return NextResponse.json(
            {
              ok: false,
              error: "批量外部感知事件数量需在 1～50 条之间",
              external_send: false,
              fact_write: false,
            },
            { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
          );
        }
        const validEvents: Array<Record<string, unknown>> = [];
        for (const item of body.events) {
          const ev =
            item && typeof item === "object" && !Array.isArray(item)
              ? (item as Record<string, unknown>)
              : null;
          const evSource = ev ? optString(ev.source, 48) : undefined;
          const evContent = ev ? optString(ev.content, 2000) : undefined;
          if (!ev || !evSource || !ALLOWED_PERCEPTION_SOURCES.has(evSource) || !evContent) {
            return NextResponse.json(
              {
                ok: false,
                error: "批量感知事件中包含无效条目（需合法 source + content）",
                external_send: false,
                fact_write: false,
              },
              { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
            );
          }
          validEvents.push(ev);
        }
        const result = await postL5EngineAction(
          "/perception/ingest",
          {
            events: validEvents,
            ...(triggerCruise !== undefined ? { triggerCruise } : {}),
          },
          clientOpts
        );
        return NextResponse.json(result.body, {
          status: result.status,
          headers: AUTONOMY_NO_STORE_HEADERS,
        });
      }
      const rawEvent =
        body.event && typeof body.event === "object" && !Array.isArray(body.event)
          ? (body.event as Record<string, unknown>)
          : null;
      const source = rawEvent ? optString(rawEvent.source, 48) : undefined;
      const content = rawEvent ? optString(rawEvent.content, 2000) : undefined;
      if (!rawEvent || !source || !ALLOWED_PERCEPTION_SOURCES.has(source) || !content) {
        return NextResponse.json(
          {
            ok: false,
            error: "需要合法的外部感知事件（source + content）",
            external_send: false,
            fact_write: false,
          },
          { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
        );
      }
      const result = await postL5EngineAction(
        "/perception/ingest",
        {
          event: rawEvent,
          ...(triggerCruise !== undefined ? { triggerCruise } : {}),
        },
        clientOpts
      );
      return NextResponse.json(result.body, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
    }

    return NextResponse.json(
      { ok: false, error: "不支持的操作类型", external_send: false, fact_write: false },
      { status: 400, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "L5 引擎服务暂不可用",
        external_send: false,
        fact_write: false,
      },
      { status: 503, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }
}
