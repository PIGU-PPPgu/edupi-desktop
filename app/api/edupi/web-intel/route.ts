import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import {
  AUTONOMY_NO_STORE_HEADERS,
  callCoreAutonomyRpc,
  coreAutonomyErrorResponse,
} from "@/lib/edupi-core-autonomy";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import {
  buildWebIntelActivityPerceptionEvent,
  buildWebIntelPromotePerceptionEvent,
  emitL5PerceptionEvents,
} from "@/lib/edupi-l5-perception-emitter";

export const dynamic = "force-dynamic";

const ALLOWED_DOMAINS = new Set([
  "teaching_preparation",
  "student_followup",
  "lesson_reflection",
  "calendar_administration",
  "parent_communication",
  "safety_privacy",
]);
const ALLOWED_REVIEWS = new Set(["accept", "dismiss", "bookmark", "flag_outdated", "restore"]);
const ALLOWED_PROMOTE_TARGETS = new Set(["g1_reference_material", "g5_parent_link_draft"]);
const ALLOWED_TRIGGERS = new Set(["manual", "scheduled", "context_change"]);

function optionalString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

export async function GET(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ ok: false, error: "禁止访问" }, { status: 403, headers: AUTONOMY_NO_STORE_HEADERS });
  }
  try {
    const url = new URL(request.url);
    const payload: Record<string, unknown> = {};
    const status = optionalString(url.searchParams.get("status"), 160);
    const domain = optionalString(url.searchParams.get("domain"), 160);
    const subject = optionalString(url.searchParams.get("subject"), 160);
    const gradeBand = optionalString(url.searchParams.get("grade_band"), 160);
    const trustTier = optionalString(url.searchParams.get("trust_tier"), 160);
    const includeDismissed = url.searchParams.get("include_dismissed");
    const limitRaw = url.searchParams.get("limit");

    if (status) payload.status = status;
    if (domain) payload.domain = domain;
    if (subject) payload.subject = subject;
    if (gradeBand) payload.grade_band = gradeBand;
    if (trustTier) payload.trust_tier = trustTier;
    if (includeDismissed === "true" || includeDismissed === "1") payload.include_dismissed = true;
    else if (includeDismissed === "false" || includeDismissed === "0") payload.include_dismissed = false;
    if (limitRaw !== null) {
      const parsed = Number.parseInt(limitRaw, 10);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 200) payload.limit = parsed;
    }

    const result = await callCoreAutonomyRpc("web_intel_read", payload, { signal: request.signal });
    return NextResponse.json(result, { headers: AUTONOMY_NO_STORE_HEADERS });
  } catch (error) {
    return coreAutonomyErrorResponse(error, "读取合规教研情报失败");
  }
}

export async function POST(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ ok: false, error: "禁止访问" }, { status: 403, headers: AUTONOMY_NO_STORE_HEADERS });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ ok: false, error: "请求格式必须为 JSON" }, { status: 415, headers: AUTONOMY_NO_STORE_HEADERS });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await parseJsonWithinLimit(request, 32 * 1024);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "无效的请求体" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "无法解析 JSON 请求体" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
  }

  const action = optionalString(body.action, 40);
  try {
    if (action === "collect") {
      const payload: Record<string, unknown> = {};
      const trigger = optionalString(body.trigger, 32);
      if (trigger && ALLOWED_TRIGGERS.has(trigger)) payload.trigger = trigger;
      if (typeof body.force === "boolean") payload.force = body.force;
      if (Array.isArray(body.source_ids)) {
        const ids = body.source_ids
          .map((item) => optionalString(item, 160))
          .filter((item): item is string => Boolean(item))
          .slice(0, 50);
        if (ids.length > 0) payload.source_ids = ids;
      }
      if (Array.isArray(body.contexts)) {
        const contexts = body.contexts
          .slice(0, 8)
          .map((entry) => {
            if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
            const raw = entry as Record<string, unknown>;
            const topic = optionalString(raw.topic, 160);
            if (!topic) return null;
            const ctx: Record<string, unknown> = { topic };
            const domain = optionalString(raw.domain, 40);
            if (domain && ALLOWED_DOMAINS.has(domain)) ctx.domain = domain;
            const gradeBand = optionalString(raw.gradeBand, 40);
            if (gradeBand) ctx.gradeBand = gradeBand;
            const subject = optionalString(raw.subject, 60);
            if (subject) ctx.subject = subject;
            const triggerSource = optionalString(raw.trigger_source, 80);
            if (triggerSource) ctx.trigger_source = triggerSource;
            if (Array.isArray(raw.keywords)) {
              const keywords = raw.keywords
                .map((k) => optionalString(k, 80))
                .filter((k): k is string => Boolean(k))
                .slice(0, 10);
              if (keywords.length > 0) ctx.keywords = keywords;
            }
            return ctx;
          })
          .filter((item): item is Record<string, unknown> => item !== null);
        if (contexts.length > 0) payload.contexts = contexts;
      }
      const result = await callCoreAutonomyRpc("web_intel_collect", payload, {
        signal: request.signal,
        timeoutMs: 45_000,
      });
      void emitL5PerceptionEvents([
        buildWebIntelActivityPerceptionEvent({ action: "collect", result }),
      ]).catch(() => {});
      return NextResponse.json(result, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    if (action === "review") {
      const itemId = optionalString(body.item_id, 160);
      const decision = optionalString(body.decision, 32);
      if (!itemId || !decision || !ALLOWED_REVIEWS.has(decision)) {
        return NextResponse.json({ ok: false, error: "缺少有效的 item_id 或 review decision" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
      }
      const payload: Record<string, unknown> = { item_id: itemId, decision };
      if (typeof body.note === "string") payload.note = body.note.trim().slice(0, 2000) || null;
      const result = await callCoreAutonomyRpc("web_intel_review", payload, { signal: request.signal });
      void emitL5PerceptionEvents([
        buildWebIntelActivityPerceptionEvent({
          action: "review",
          itemId,
          decision,
          note: typeof payload.note === "string" ? payload.note : null,
          result,
        }),
      ]).catch(() => {});
      return NextResponse.json(result, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    if (action === "promote") {
      const itemId = optionalString(body.item_id, 160);
      const target = optionalString(body.target, 60);
      if (!itemId || !target || !ALLOWED_PROMOTE_TARGETS.has(target)) {
        return NextResponse.json({ ok: false, error: "缺少有效的 item_id 或 target" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
      }
      const payload: Record<string, unknown> = { item_id: itemId, target };
      if (body.scope && typeof body.scope === "object" && !Array.isArray(body.scope)) {
        const rawScope = body.scope as Record<string, unknown>;
        const scope: Record<string, string | null> = {};
        const classId = optionalString(rawScope.class_id, 160);
        const subject = optionalString(rawScope.subject, 160);
        if (classId) scope.class_id = classId;
        if (subject) scope.subject = subject;
        if (Object.keys(scope).length > 0) payload.scope = scope;
      }
      if (typeof body.note === "string") payload.note = body.note.trim().slice(0, 2000) || null;
      const result = await callCoreAutonomyRpc("web_intel_promote", payload, { signal: request.signal });
      const resObj = result && typeof result === "object" ? (result as Record<string, unknown>) : null;
      if (resObj?.ok !== false) {
        void emitL5PerceptionEvents([
          buildWebIntelPromotePerceptionEvent({
            itemId,
            target,
            note: typeof payload.note === "string" ? payload.note : null,
            scope:
              payload.scope && typeof payload.scope === "object"
                ? (payload.scope as { class_id?: string | null; subject?: string | null })
                : null,
            result,
          }),
        ]).catch(() => {});
      }
      return NextResponse.json(result, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    return NextResponse.json({ ok: false, error: "不支持的操作类型（支持 collect / review / promote）" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
  } catch (error) {
    return coreAutonomyErrorResponse(error, "教研情报操作失败");
  }
}
