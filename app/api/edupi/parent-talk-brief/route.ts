import { NextResponse } from "next/server";
import { callCloudL5MobileChat } from "@/lib/edupi-l5-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const studentId = (url.searchParams.get("student_id") || "").trim();
    const studentName = (url.searchParams.get("student_name") || "").trim();
    const className = (url.searchParams.get("class_name") || "").trim();
    const rawDays = Number.parseInt(url.searchParams.get("window_days") || "30", 10);
    const windowDays = Number.isFinite(rawDays) ? Math.max(7, Math.min(90, rawDays)) : 30;

    if (!studentId && !studentName) {
      return NextResponse.json(
        { ok: false, error: "请提供 student_id 或 student_name" },
        { status: 400 },
      );
    }

    const qs = ["mode=student_parent_brief", `window_days=${windowDays}`];
    if (studentId) qs.push(`student_id=${encodeURIComponent(studentId)}`);
    if (studentName) qs.push(`student_name=${encodeURIComponent(studentName)}`);
    if (className) qs.push(`class_name=${encodeURIComponent(className)}`);

    const cloudRes = await callCloudL5MobileChat({
      method: "GET",
      query: qs.join("&"),
      timeoutMs: 18_000,
    });

    if (!cloudRes.connected) {
      return NextResponse.json({
        ok: true,
        cloudConnected: false,
        brief: null,
        cloudError: String(cloudRes.data?.error || "尚未连接云端工作区"),
        external_send: false,
      });
    }

    if (cloudRes.status >= 400) {
      return NextResponse.json(
        {
          ok: false,
          cloudConnected: true,
          error: String(
            cloudRes.data?.message || cloudRes.data?.error || `云端请求失败（HTTP ${cloudRes.status}）`,
          ),
        },
        { status: cloudRes.status },
      );
    }

    return NextResponse.json({
      ok: true,
      cloudConnected: true,
      workspaceId: cloudRes.workspaceId,
      brief: cloudRes.data,
      external_send: false,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const studentName = typeof body.student_name === "string" ? body.student_name.trim() : "";
    const summary = typeof body.summary === "string" ? body.summary.trim() : "";
    if (!studentName || !summary) {
      return NextResponse.json(
        { ok: false, error: "学生姓名和谈话摘要不能为空" },
        { status: 400 },
      );
    }

    const cloudRes = await callCloudL5MobileChat({
      method: "POST",
      body: {
        action: "parent_talk_log",
        ...(typeof body.student_id === "string" && body.student_id.trim()
          ? { student_id: body.student_id.trim() }
          : {}),
        student_name: studentName,
        ...(typeof body.class_name === "string" && body.class_name.trim()
          ? { class_name: body.class_name.trim() }
          : {}),
        summary: summary.slice(0, 600),
        create_followup_task: body.create_followup_task === true,
        followup_days:
          typeof body.followup_days === "number" && Number.isFinite(body.followup_days)
            ? Math.max(1, Math.min(30, Math.trunc(body.followup_days)))
            : 7,
        ...(typeof body.idempotency_key === "string" && body.idempotency_key.trim()
          ? { idempotency_key: body.idempotency_key.trim() }
          : {}),
      },
      timeoutMs: 18_000,
    });

    if (!cloudRes.connected || cloudRes.status >= 400) {
      return NextResponse.json(
        {
          ok: false,
          error: String(cloudRes.data?.message || cloudRes.data?.error || "保存谈话记录失败"),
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
