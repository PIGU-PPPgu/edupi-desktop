import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import { createEduPiCloudClient, EduPiCloudError } from "@/lib/edupi-cloud-client";
import { captureEducationWriteScope, stateScopeKey } from "@/lib/edupi-cloud-request-scope";
import { AUTONOMY_NO_STORE_HEADERS } from "@/lib/edupi-core-autonomy";
import {
  buildDesktopCoreV2Snapshot,
  installDesktopScienceSandbox,
  saveDesktopAnticipatoryPrefs,
} from "@/lib/edupi-core-v2";
import {
  collectDesktopCoreV2EducationContext,
  executeDesktopCoreV2Prebuild,
  syncDesktopAnticipatoryWithCoreL5,
} from "@/lib/edupi-core-v2-runtime";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

export const dynamic = "force-dynamic";

function coreV2ErrorResponse(error: unknown, fallbackMessage: string) {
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
      error: error instanceof Error ? error.message : fallbackMessage,
      external_send: false,
    },
    { status: 500, headers: AUTONOMY_NO_STORE_HEADERS },
  );
}

async function assertLocalCoreV2Scope(request: Request, actionLabel: string) {
  const client = createEduPiCloudClient();
  const selected = await captureEducationWriteScope(request, client);
  if (selected.mode === "cloud") {
    throw new EduPiCloudError(
      "unsupported_cloud_operation",
      `云端工作区暂不支持${actionLabel}。`,
      409,
    );
  }
  const initialScopeKey = stateScopeKey(await client.state());
  return async () => {
    const current = await client.state();
    if (current.mode === "cloud" || stateScopeKey(current) !== initialScopeKey) {
      throw new EduPiCloudError("scope_changed", "工作区已改变，请刷新后再操作。", 409);
    }
  };
}

export async function GET(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ ok: false, error: "禁止访问" }, { status: 403, headers: AUTONOMY_NO_STORE_HEADERS });
  }
  try {
    await assertLocalCoreV2Scope(request, "查看本地 Core v2 自主状态");
    const url = new URL(request.url);
    const refresh = url.searchParams.get("refresh") === "1";
    const context = await collectDesktopCoreV2EducationContext({ signal: request.signal });
    const snapshot = buildDesktopCoreV2Snapshot({
      events: context.events,
      workspaceSummary: context.workspaceSummary,
      educationSnapshotConnected: context.connected,
      dataRoot: context.dataRoot,
      codeRoot: context.roots?.runtime.root ?? null,
      forceProbeRefresh: refresh,
    });
    return NextResponse.json(snapshot, { headers: AUTONOMY_NO_STORE_HEADERS });
  } catch (error) {
    return coreV2ErrorResponse(error, "读取 Core v2 状态失败");
  }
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
    try {
      const ensureSameScope = await assertLocalCoreV2Scope(request, "修改本地 Core v2 提前备好设置");
      const context = await collectDesktopCoreV2EducationContext({ signal: request.signal });
      await ensureSameScope();
      const savedPrefs = saveDesktopAnticipatoryPrefs(patch, undefined, context.dataRoot);
      const prelim = buildDesktopCoreV2Snapshot({
        events: context.events,
        workspaceSummary: context.workspaceSummary,
        educationSnapshotConnected: context.connected,
        dataRoot: context.dataRoot,
        codeRoot: context.roots?.runtime.root ?? null,
        skipPythonProbe: true,
      });
      await ensureSameScope();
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
        dataRoot: context.dataRoot,
        codeRoot: context.roots?.runtime.root ?? null,
        coreSync,
      });
      return NextResponse.json(snapshot, { headers: AUTONOMY_NO_STORE_HEADERS });
    } catch (error) {
      return coreV2ErrorResponse(error, "更新提前备好设置失败");
    }
  }

  if (action === "run_prebuild") {
    const eventKey = typeof body.event_key === "string" && body.event_key.trim() ? body.event_key.trim() : undefined;
    try {
      await assertLocalCoreV2Scope(request, "本地 Core v2 提前备好执行");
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
        dataRoot: execResult.context.dataRoot,
        codeRoot: execResult.context.roots?.runtime.root ?? null,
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
      return coreV2ErrorResponse(error, "提前备好执行失败");
    }
  }

  if (action === "probe_sandbox") {
    try {
      await assertLocalCoreV2Scope(request, "探测本地科学计算沙箱");
      const context = await collectDesktopCoreV2EducationContext({ signal: request.signal });
      return NextResponse.json(
        buildDesktopCoreV2Snapshot({
          events: context.events,
          workspaceSummary: context.workspaceSummary,
          educationSnapshotConnected: context.connected,
          dataRoot: context.dataRoot,
          codeRoot: context.roots?.runtime.root ?? null,
          forceProbeRefresh: true,
        }),
        { headers: AUTONOMY_NO_STORE_HEADERS },
      );
    } catch (error) {
      return coreV2ErrorResponse(error, "探测本地科学计算沙箱失败");
    }
  }

  if (action === "install_science_sandbox") {
    try {
      const ensureSameScope = await assertLocalCoreV2Scope(request, "安装本地科学计算沙箱");
      const installResult = await installDesktopScienceSandbox();
      await ensureSameScope();
      if (!installResult.ok) {
        return NextResponse.json(
          {
            ok: false,
            in_progress: Boolean(installResult.in_progress),
            override_conflict: Boolean(installResult.override_conflict),
            error: installResult.error || "安装本地科学计算沙箱失败",
            sandbox: installResult.sandbox ?? null,
            external_send: false,
          },
          {
            status: installResult.in_progress || installResult.override_conflict ? 409 : 503,
            headers: AUTONOMY_NO_STORE_HEADERS,
          },
        );
      }
      const context = await collectDesktopCoreV2EducationContext({ signal: request.signal });
      const snapshot = buildDesktopCoreV2Snapshot({
        events: context.events,
        workspaceSummary: context.workspaceSummary,
        educationSnapshotConnected: context.connected,
        dataRoot: context.dataRoot,
        codeRoot: context.roots?.runtime.root ?? null,
        forceProbeRefresh: true,
      });
      return NextResponse.json(
        {
          ...snapshot,
          sandbox_install: {
            ok: true,
            venv_dir_label: installResult.venv_dir_label,
            installed_packages: installResult.installed_packages,
          },
        },
        { headers: AUTONOMY_NO_STORE_HEADERS },
      );
    } catch (error) {
      return coreV2ErrorResponse(error, "安装本地科学计算沙箱失败");
    }
  }

  return NextResponse.json(
    { ok: false, error: `不支持的 Core v2 操作: ${action || "empty"}`, external_send: false },
    { status: 400, headers: AUTONOMY_NO_STORE_HEADERS },
  );
}
