import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import { DESKTOP_API_TOKEN_ENV } from "@/lib/desktop-api";
import { isDesktopApiRequestAllowed } from "@/lib/desktop-api-auth";
import { AUTONOMY_NO_STORE_HEADERS } from "@/lib/edupi-core-autonomy";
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
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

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

/**
 * Authorize L5 Engine API requests strictly:
 * - In packaged Desktop builds (`PI_DESKTOP_API_TOKEN` configured), require valid
 *   per-process `X-Pi-Desktop-Token` + loopback Host + same-origin checks.
 * - In local browser dev mode (no desktop token), require `isApiRequestAllowed`
 *   AND strict loopback-only Host & request URL hostname (blocking LAN IPs).
 */
export function isL5EngineApiRequestAllowed(request: Request): boolean {
  const desktopToken = process.env[DESKTOP_API_TOKEN_ENV];
  if (desktopToken !== undefined) {
    return isDesktopApiRequestAllowed(request, desktopToken);
  }
  if (!isApiRequestAllowed(request)) return false;
  const host = request.headers.get("host");
  if (!host) return false;
  try {
    const hostname = new URL(`http://${host}`).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    const requestHostname = new URL(request.url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return [hostname, requestHostname].every(
      (value) => value === "localhost" || value === "127.0.0.1" || value === "::1"
    );
  } catch {
    return false;
  }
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

export async function GET(request: Request) {
  if (!isL5EngineApiRequestAllowed(request)) {
    return NextResponse.json(
      { ok: false, error: "禁止访问", external_send: false, fact_write: false },
      { status: 403, headers: AUTONOMY_NO_STORE_HEADERS }
    );
  }

  try {
    const target = await ensureEduPiL5DaemonTarget();
    if (!target) {
      return NextResponse.json(emptyOfflineL5Inbox(), { headers: AUTONOMY_NO_STORE_HEADERS });
    }
    const clientOpts = {
      signal: request.signal,
      baseUrl: target.baseUrl,
      authToken: target.authToken,
    };

    const url = new URL(request.url);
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
    const parsed = await parseJsonWithinLimit(request, 64 * 1024);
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
      const result = await postL5EngineAction(
        "/approve",
        {
          runId,
          decision,
          feedback,
          ...(dismissedCategory ? { dismissedCategory } : {}),
        },
        clientOpts
      );
      return NextResponse.json(result.body, {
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
        { event: rawEvent },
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
