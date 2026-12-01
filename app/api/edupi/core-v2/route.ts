import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import { AUTONOMY_NO_STORE_HEADERS } from "@/lib/edupi-core-autonomy";
import { readEduPiKernelProjection, resolveEduPiBridgeRoots } from "@/lib/edupi-core-snapshot";
import {
  buildDesktopCoreV2Snapshot,
  saveDesktopAnticipatoryPrefs,
  type DesktopAnticipatoryEvent,
} from "@/lib/edupi-core-v2";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

export const dynamic = "force-dynamic";

async function collectDesktopCalendarAndTaskEvents(): Promise<DesktopAnticipatoryEvent[]> {
  try {
    const roots = resolveEduPiBridgeRoots();
    const projection = await readEduPiKernelProjection({ roots });
    const workspace = (projection as { education_workspace?: Record<string, unknown> })?.education_workspace || {};
    const events: DesktopAnticipatoryEvent[] = [];

    const tasks = Array.isArray(workspace.tasks) ? (workspace.tasks as Array<Record<string, unknown>>) : [];
    for (const t of tasks) {
      if (t.stage === "done") continue;
      const due = typeof t.due_date === "string" ? t.due_date.slice(0, 10) : "";
      const title = typeof t.title === "string" ? t.title.trim() : "";
      if (due && title) {
        events.push({
          id: String(t.task_id || t.id || `task-${due}`),
          title,
          due_date: due,
          source: "task",
        });
      }
    }

    const calendarItems = Array.isArray(workspace.calendar_events)
      ? (workspace.calendar_events as Array<Record<string, unknown>>)
      : Array.isArray(workspace.schedule_occurrences)
        ? (workspace.schedule_occurrences as Array<Record<string, unknown>>)
        : [];
    for (const c of calendarItems) {
      const due = String(c.date || c.due_date || c.occurrence_date || "").slice(0, 10);
      const title = String(c.title || c.name || "").trim();
      if (due && title) {
        events.push({
          id: String(c.id || c.event_id || `cal-${due}`),
          title,
          due_date: due,
          source: "calendar",
        });
      }
    }
    return events;
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ ok: false, error: "禁止访问" }, { status: 403, headers: AUTONOMY_NO_STORE_HEADERS });
  }
  const url = new URL(request.url);
  const refresh = url.searchParams.get("refresh") === "1";
  const events = await collectDesktopCalendarAndTaskEvents();
  const snapshot = buildDesktopCoreV2Snapshot({
    events,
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
    saveDesktopAnticipatoryPrefs(patch);
    const events = await collectDesktopCalendarAndTaskEvents();
    return NextResponse.json(buildDesktopCoreV2Snapshot({ events }), { headers: AUTONOMY_NO_STORE_HEADERS });
  }

  if (action === "probe_sandbox") {
    const events = await collectDesktopCalendarAndTaskEvents();
    return NextResponse.json(
      buildDesktopCoreV2Snapshot({ events, forceProbeRefresh: true }),
      { headers: AUTONOMY_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { ok: false, error: `不支持的 Core v2 操作: ${action || "empty"}`, external_send: false },
    { status: 400, headers: AUTONOMY_NO_STORE_HEADERS },
  );
}
