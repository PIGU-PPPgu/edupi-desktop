import { NextResponse } from "next/server";
import { callCloudL5MobileChat } from "@/lib/edupi-l5-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const className = (url.searchParams.get("class_name") || "").trim();
    const rawOffset = Number.parseInt(url.searchParams.get("week_offset") || "0", 10);
    const weekOffset = Number.isFinite(rawOffset) ? Math.max(-8, Math.min(0, rawOffset)) : 0;

    const qs = ["mode=weekly_homeroom_digest"];
    if (className) qs.push(`class_name=${encodeURIComponent(className)}`);
    if (weekOffset !== 0) qs.push(`week_offset=${encodeURIComponent(String(weekOffset))}`);

    const cloudRes = await callCloudL5MobileChat({
      method: "GET",
      query: qs.join("&"),
      timeoutMs: 18_000,
    });

    if (!cloudRes.connected) {
      return NextResponse.json({
        ok: true,
        cloudConnected: false,
        digest: null,
        cloudError: String(cloudRes.data?.error || "尚未连接云端工作区"),
      });
    }
    if (cloudRes.status >= 400) {
      return NextResponse.json(
        {
          ok: false,
          cloudConnected: true,
          error: String(cloudRes.data?.message || cloudRes.data?.error || `云端请求失败（HTTP ${cloudRes.status}）`),
        },
        { status: cloudRes.status },
      );
    }

    return NextResponse.json({
      ok: true,
      cloudConnected: true,
      workspaceId: cloudRes.workspaceId,
      digest: cloudRes.data,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const actionKind = typeof body.action_kind === "string" ? body.action_kind.trim() : "";
    if (
      actionKind !== "create_task" &&
      actionKind !== "create_all_tasks" &&
      actionKind !== "append_comment_evidence"
    ) {
      return NextResponse.json({ ok: false, error: "不支持的操作类型" }, { status: 400 });
    }

    const cloudRes = await callCloudL5MobileChat({
      method: "POST",
      body: {
        action: "weekly_digest_apply",
        action_kind: actionKind,
        week_start: typeof body.week_start === "string" ? body.week_start : null,
        class_name: typeof body.class_name === "string" ? body.class_name : null,
        tasks: Array.isArray(body.tasks) ? body.tasks : undefined,
        evidence_items: Array.isArray(body.evidence_items) ? body.evidence_items : undefined,
      },
      timeoutMs: 18_000,
    });

    if (!cloudRes.connected || cloudRes.status >= 400) {
      return NextResponse.json(
        {
          ok: false,
          error: String(cloudRes.data?.message || cloudRes.data?.error || "执行失败"),
        },
        { status: cloudRes.connected ? cloudRes.status : 503 },
      );
    }

    return NextResponse.json({
      ok: true,
      ...cloudRes.data,
      external_send: false,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
