import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import { captureEducationWriteScope } from "@/lib/edupi-cloud-request-scope";
import { AUTONOMY_NO_STORE_HEADERS } from "@/lib/edupi-core-autonomy";
import { isL5EngineApiRequestAllowed } from "@/lib/edupi-l5-api-auth";
import {
  ensureEduPiL5DaemonTarget,
  resolveAutoSupervisedL5Config,
} from "@/lib/edupi-l5-daemon-supervisor";
import {
  emptyOfflineL5Inbox,
  fetchL5EngineArtifact,
  fetchL5EngineInbox,
  fetchL5EngineTrace,
  L5_ARTIFACT_FILENAME_RE,
  postL5EngineAction,
  type L5EngineInboxSnapshot,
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

function optString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function buildContentDispositionAttachment(fileName: string): string {
  const ext = fileName.endsWith(".md") ? "md" : "docx";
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
  expectedExt: ".docx" | ".md",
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
      headers.set("Content-Type", artifact.contentType || "application/octet-stream");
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
            readyPackMarkdownPath: sanitizeArtifactPath(
              sp.readyPackMarkdownPath as string | null | undefined,
              ".md",
              allowedDir
            ),
          },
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
            const mdName =
              typeof outObj?.readyPackMarkdownPath === "string"
                ? path.basename(outObj.readyPackMarkdownPath)
                : "";
            const noteParts = [
              `来源：L5 主动就绪收件箱采纳（runId: ${runId}，external_send=false）`,
              ...(docxName ? [`Word 成品：${docxName}`] : []),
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
              artifactNames: [docxName, mdName].filter(Boolean),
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
      const result = await postL5EngineAction("/cycle", payload, clientOpts);
      return NextResponse.json(result.body, {
        status: result.status,
        headers: AUTONOMY_NO_STORE_HEADERS,
      });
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
