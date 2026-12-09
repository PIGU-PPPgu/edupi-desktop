import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import {
  AUTONOMY_NO_STORE_HEADERS,
  callCoreAutonomyRpc,
  coreAutonomyErrorResponse,
} from "@/lib/edupi-core-autonomy";
import { ensureEduPiL5DaemonTarget } from "@/lib/edupi-l5-daemon-supervisor";
import { postL5EngineAction } from "@/lib/edupi-l5-engine-client";
import {
  computeL5PerceptionEventId,
  emitL5PerceptionEvents,
  redactL5PerceptionText,
} from "@/lib/edupi-l5-perception-emitter";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

export const dynamic = "force-dynamic";

const ALLOWED_DOMAINS = new Set([
  "teaching_preparation",
  "student_followup",
  "lesson_reflection",
  "calendar_administration",
  "parent_communication",
  "safety_privacy",
  "web_intelligence",
]);
const ALLOWED_DECISIONS = new Set(["accept", "modify", "hold", "dismiss", "reject"]);
const ALLOWED_RISK_LEVELS = new Set(["low", "medium", "high"]);

function optionalString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function clamp01(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

export async function GET(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ ok: false, error: "禁止访问" }, { status: 403, headers: AUTONOMY_NO_STORE_HEADERS });
  }
  try {
    const url = new URL(request.url);
    const payload: Record<string, unknown> = {};
    const limitPred = url.searchParams.get("limit_predictions");
    const limitRef = url.searchParams.get("limit_reflections");
    if (limitPred !== null) {
      const parsed = Number.parseInt(limitPred, 10);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 100) payload.limit_predictions = parsed;
    }
    if (limitRef !== null) {
      const parsed = Number.parseInt(limitRef, 10);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 100) payload.limit_reflections = parsed;
    }
    const result = await callCoreAutonomyRpc("l5_workspace_read", payload, { signal: request.signal });
    return NextResponse.json(result, { headers: AUTONOMY_NO_STORE_HEADERS });
  } catch (error) {
    return coreAutonomyErrorResponse(error, "读取 L5 主动工作区失败");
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
    const parsed = await parseJsonWithinLimit(request, 64 * 1024);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "无效的请求体" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "无法解析 JSON 请求体" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
  }

  const action = optionalString(body.action, 40);
  try {
    if (action === "cycle") {
      const rawObs = Array.isArray(body.observations) ? body.observations : [];
      const observations = rawObs
        .slice(0, 60)
        .map((entry) => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
          const raw = entry as Record<string, unknown>;
          const domain = optionalString(raw.domain, 40);
          const topicKey = optionalString(raw.topic_key, 160);
          const title = optionalString(raw.title, 240);
          const evidenceIds = Array.isArray(raw.evidence_ids)
            ? raw.evidence_ids.map((id) => optionalString(id, 160)).filter((id): id is string => Boolean(id)).slice(0, 20)
            : [];
          if (!domain || !ALLOWED_DOMAINS.has(domain) || !topicKey || !title || evidenceIds.length === 0) return null;
          const item: Record<string, unknown> = {
            domain,
            topic_key: topicKey,
            title,
            urgency: clamp01(raw.urgency, 0.7),
            evidence_quality: clamp01(raw.evidence_quality, 0.8),
            evidence_ids: evidenceIds,
          };
          const observationId = optionalString(raw.observation_id, 160);
          if (observationId) item.observation_id = observationId;
          const summary = optionalString(raw.summary, 1000);
          if (summary) item.summary = summary;
          const subject = optionalString(raw.subject, 60);
          if (subject) item.subject = subject;
          const gradeBand = optionalString(raw.grade_band, 40);
          if (gradeBand) item.grade_band = gradeBand;
          const risk = optionalString(raw.safety_risk_level, 16);
          if (risk && ALLOWED_RISK_LEVELS.has(risk)) item.safety_risk_level = risk;
          const sourceRef = optionalString(raw.source_ref, 240);
          if (sourceRef) item.source_ref = sourceRef;
          return item;
        })
        .filter((item): item is Record<string, unknown> => item !== null);

      const payload: Record<string, unknown> = {
        observations,
        include_web_intel: body.include_web_intel !== false,
      };
      const at = optionalString(body.at, 40);
      if (at && at.length >= 20) payload.at = at;

      const result = await callCoreAutonomyRpc("l5_workspace_cycle", payload, { signal: request.signal });
      if (observations.length > 0) {
        const localEvents = observations
          .map((obs) => {
            const title = typeof obs.title === "string" ? obs.title : "";
            const summary = typeof obs.summary === "string" ? obs.summary : "";
            const safeContent = redactL5PerceptionText(summary || title, 800);
            if (!safeContent) return null;
            const domain = typeof obs.domain === "string" ? obs.domain : "workspace";
            const topicKey = typeof obs.topic_key === "string" ? obs.topic_key : title;
            return {
              eventId: computeL5PerceptionEventId("l5ws", `${domain}:${topicKey}:${safeContent}`),
              source:
                domain === "web_intelligence"
                  ? ("web_intel_alert" as const)
                  : ("academic_portal_notice" as const),
              sender: `desktop:l5-workspace:${domain}`,
              channel: "admin_group" as const,
              title: title.slice(0, 120),
              content: safeContent,
            };
          })
          .filter((ev): ev is NonNullable<typeof ev> => ev !== null);
        if (localEvents.length > 0) {
          void emitL5PerceptionEvents(localEvents, { triggerCruise: false }).catch(() => {});
        }
      }
      return NextResponse.json(result, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    if (action === "feedback") {
      const domain = optionalString(body.domain, 40);
      const topicKey = optionalString(body.topic_key, 160);
      const decision = optionalString(body.decision, 24);
      if (!domain || !ALLOWED_DOMAINS.has(domain) || !topicKey || !decision || !ALLOWED_DECISIONS.has(decision)) {
        return NextResponse.json({ ok: false, error: "缺少有效的 domain / topic_key / decision" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
      }
      const payload: Record<string, unknown> = {
        domain,
        topic_key: topicKey,
        decision,
      };
      const predictionId = optionalString(body.prediction_id, 160);
      if (predictionId) payload.prediction_id = predictionId;
      if (typeof body.note === "string") payload.note = body.note.trim().slice(0, 1000) || null;
      const at = optionalString(body.at, 40);
      if (at && at.length >= 20) payload.at = at;

      const result = await callCoreAutonomyRpc("l5_workspace_feedback", payload, { signal: request.signal });
      const rawNote = typeof payload.note === "string" ? payload.note : "";
      if (rawNote || decision === "dismiss" || decision === "reject") {
        const mirrorValue =
          rawNote || `[${domain}/${topicKey}] 教师反馈：${decision === "dismiss" ? "此类建议可减少打扰" : "无需该项主动建议"}`;
        void ensureEduPiL5DaemonTarget()
          .then((target) => {
            if (!target) return;
            return postL5EngineAction(
              "/preferences",
              { action: "upsert", kind: "feedback_note", value: mirrorValue.slice(0, 400) },
              { baseUrl: target.baseUrl, authToken: target.authToken }
            );
          })
          .catch(() => {});
      }
      return NextResponse.json(result, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    return NextResponse.json({ ok: false, error: "不支持的操作类型（支持 cycle / feedback）" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
  } catch (error) {
    return coreAutonomyErrorResponse(error, "L5 主动工作区操作失败");
  }
}
