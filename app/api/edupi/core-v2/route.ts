import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import { EduPiCloudError } from "@/lib/edupi-cloud-client";
import { captureEducationWriteScope } from "@/lib/edupi-cloud-request-scope";
import { AUTONOMY_NO_STORE_HEADERS } from "@/lib/edupi-core-autonomy";
import {
  buildDesktopCoreV2Snapshot,
  saveDesktopAnticipatoryPrefs,
} from "@/lib/edupi-core-v2";
import {
  collectDesktopCoreV2EducationContext,
  executeDesktopCoreV2Prebuild,
  syncDesktopAnticipatoryWithCoreL5,
} from "@/lib/edupi-core-v2-runtime";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ ok: false, error: "禁止访问" }, { status: 403, headers: AUTONOMY_NO_STORE_HEADERS });
  }
  const url = new URL(request.url);
  const refresh = url.searchParams.get("refresh") === "1";
  const context = await collectDesktopCoreV2EducationContext({ signal: request.signal });
  const snapshot = buildDesktopCoreV2Snapshot({
    events: context.events,
    workspaceSummary: context.workspaceSummary,
    educationSnapshotConnected: context.connected,
    forceProbeRefresh: refresh,
  });
  return NextResponse.json(snapshot, { headers: AUTONOMY_NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ ok: false, error: "禁止访问" }, { status: 403, headers: AUTONOMY_NO_STORE_HEADERS });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json(
      { ok: false, error: "需要 application/json 请求体", external_send: false },
      { status: 415, headers: AUTONOMY_NO_STORE_HEADERS },
    );
  }
  let rawParsed: unknown;
  try {
    rawParsed = await parseJsonWithinLimit(request, 32 * 1024);
  } catch {
    return NextResponse.json(
      { ok: false, error: "无效的 JSON 请求体", external_send: false },
      { status: 400, headers: AUTONOMY_NO_STORE_HEADERS },
    );
  }
  if (!rawParsed || typeof rawParsed !== "object" || Array.isArray(rawParsed)) {
    return NextResponse.json(
      { ok: false, error: "无效的 JSON 请求体", external_send: false },
      { status: 400, headers: AUTONOMY_NO_STORE_HEADERS },
    );
  }
  const body = rawParsed as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action.trim() : "";

  if (action === "update_anticipatory_prefs") {
    const patch = body.prefs && typeof body.prefs === "object" && !Array.isArray(body.prefs) ? body.prefs : body;
    const savedPrefs = saveDesktopAnticipatoryPrefs(patch);
    const context = await collectDesktopCoreV2EducationContext({ signal: request.signal });
    const prelim = buildDesktopCoreV2Snapshot({
      events: context.events,
      workspaceSummary: context.workspaceSummary,
      educationSnapshotConnected: context.connected,
      skipPythonProbe: true,
    });
    const coreSync = context.connected
      ? await syncDesktopAnticipatoryWithCoreL5({
          prefs: savedPrefs,
          scheduled: prelim.anticipatory.scheduled,
          signal: request.signal,
        })
      : { synced: false, mode: "offline" as const };
    const snapshot = buildDesktopCoreV2Snapshot({
      events: context.events,
      workspaceSummary: context.workspaceSummary,
      educationSnapshotConnected: context.connected,
      coreSync,
    });
    return NextResponse.json(snapshot, { headers: AUTONOMY_NO_STORE_HEADERS });
  }

  if (action === "run_prebuild") {
    const eventKey = typeof body.event_key === "string" && body.event_key.trim() ? body.event_key.trim() : undefined;
    try {
      const selected = await captureEducationWriteScope(request);
      if (selected.mode === "cloud") {
        throw new EduPiCloudError("unsupported_cloud_operation", "云端工作区暂不支持本地 Core v2 提前备好执行。", 409);
      }
      const execResult = await executeDesktopCoreV2Prebuild({
        eventKey,
        signal: request.signal,
      });
      if (!execResult.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: execResult.error,
            skipped_reason: execResult.skipped_reason,
            external_send: false,
          },
          { status: 503, headers: AUTONOMY_NO_STORE_HEADERS },
        );
      }
      const snapshot = buildDesktopCoreV2Snapshot({
        events: execResult.context.events,
        workspaceSummary: execResult.context.workspaceSummary,
        educationSnapshotConnected: execResult.context.connected,
        coreSync: execResult.core_sync,
      });
      return NextResponse.json(
        {
          ...snapshot,
          execution: {
            dispatched: execResult.dispatched,
            completed: execResult.completed,
            skipped_reason: execResult.skipped_reason,
          },
        },
        { headers: AUTONOMY_NO_STORE_HEADERS },
      );
    } catch (error) {
      if (error instanceof EduPiCloudError) {
        return NextResponse.json(
          {
            ok: false,
            code: error.code,
            error: error.message,
            external_send: false,
          },
          { status: error.status, headers: AUTONOMY_NO_STORE_HEADERS },
        );
      }
      return NextResponse.json(
        {
          ok: false,
          error: error instanceof Error ? error.message : "提前备好执行失败",
          external_send: false,
        },
        { status: 500, headers: AUTONOMY_NO_STORE_HEADERS },
      );
    }
  }

  if (action === "probe_sandbox") {
    const context = await collectDesktopCoreV2EducationContext({ signal: request.signal });
    return NextResponse.json(
      buildDesktopCoreV2Snapshot({
        events: context.events,
        workspaceSummary: context.workspaceSummary,
        educationSnapshotConnected: context.connected,
        forceProbeRefresh: true,
      }),
      { headers: AUTONOMY_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { ok: false, error: `不支持的 Core v2 操作: ${action || "empty"}`, external_send: false },
    { status: 400, headers: AUTONOMY_NO_STORE_HEADERS },
  );
}
