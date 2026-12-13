import { NextResponse } from "next/server";
import { parseJsonWithinLimit } from "@/lib/bounded-form-data";
import {
  AUTONOMY_NO_STORE_HEADERS,
  callCoreAutonomyRpc,
  coreAutonomyErrorResponse,
} from "@/lib/edupi-core-autonomy";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import {
  emitL5ImplicitFeedback,
  extractExplicitChatPreferenceCues,
} from "@/lib/edupi-l5-perception-emitter";

export const dynamic = "force-dynamic";

const ALLOWED_SURFACES = new Set(["swarm_skills", "crawler_rules", "l5_weights", "core_code_slice"]);

function optionalString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function optionalUnitNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const num = Number(value);
  if (!Number.isFinite(num)) return undefined;
  return Math.max(0, Math.min(1, num));
}

function buildSkillsQueryPayload(url: URL): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  const domain = optionalString(url.searchParams.get("domain") || url.searchParams.get("intent_domain"), 160);
  if (domain) payload.intent_domain = domain;
  const tagsRaw = url.searchParams.get("tags") || "";
  const tags = tagsRaw
    .split(",")
    .map((item) => item.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 12);
  if (tags.length > 0) payload.query_tags = tags;
  const disclosure = url.searchParams.get("disclosure");
  payload.disclosure = disclosure === "full" ? "full" : "summary";
  const limitRaw = url.searchParams.get("limit");
  if (limitRaw !== null) {
    const parsed = Number.parseInt(limitRaw, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 20) payload.limit = parsed;
  }
  const includeCanary = url.searchParams.get("include_canary");
  if (includeCanary === "false" || includeCanary === "0") payload.include_canary = false;
  else if (includeCanary === "true" || includeCanary === "1") payload.include_canary = true;
  return payload;
}

export async function GET(request: Request) {
  if (!isApiRequestAllowed(request)) {
    return NextResponse.json({ ok: false, error: "禁止访问" }, { status: 403, headers: AUTONOMY_NO_STORE_HEADERS });
  }
  try {
    const url = new URL(request.url);
    const view = optionalString(url.searchParams.get("view"), 32) || "bundle";

    if (view === "consent") {
      const consentData = await callCoreAutonomyRpc("rsi_consent_read", {}, { signal: request.signal });
      return NextResponse.json({ ok: true, ...consentData }, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    if (view === "skills") {
      const skillsData = await callCoreAutonomyRpc("rsi_skills_read", buildSkillsQueryPayload(url), {
        signal: request.signal,
      });
      return NextResponse.json({ ok: true, ...skillsData }, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    if (view === "health") {
      const [statusData, consentData] = await Promise.all([
        callCoreAutonomyRpc("rsi_status_read", {}, { signal: request.signal }),
        callCoreAutonomyRpc("rsi_consent_read", {}, { signal: request.signal }),
      ]);
      const activeSkills = Number(statusData.active_skills ?? 0);
      const canarySkills = Number(statusData.canary_skills ?? 0);
      return NextResponse.json(
        {
          ok: true,
          label: "edupi-desktop-core-rsi",
          running: false,
          status: {
            consent: consentData.consent,
            swarm_skills: {
              total_skills: activeSkills + canarySkills,
              active_skills: activeSkills,
              canary_skills: canarySkills,
              rolled_back_total: Number(statusData.rolled_back_skills ?? 0),
            },
            totals: {
              cycles_run: Number(statusData.cycles_run ?? 0),
              candidates_created: Number(statusData.candidates_created ?? 0),
              candidates_promoted: Number(statusData.candidates_promoted ?? 0),
              candidates_rolled_back: Number(statusData.candidates_rolled_back ?? 0),
              draft_pr_candidates: Number(statusData.draft_pr_candidates ?? 0),
            },
            surface_configs: {
              crawler_rules: statusData.crawler_rules,
              l5_weights: statusData.l5_weights,
            },
            live_telemetry: statusData.live_telemetry ?? null,
          },
          external_send: false,
          fact_write: false,
        },
        { headers: AUTONOMY_NO_STORE_HEADERS },
      );
    }

    const [consentData, statusData, skillsData] = await Promise.all([
      callCoreAutonomyRpc("rsi_consent_read", {}, { signal: request.signal }),
      callCoreAutonomyRpc("rsi_status_read", {}, { signal: request.signal }),
      callCoreAutonomyRpc("rsi_skills_read", { disclosure: "full", limit: 20, include_canary: true }, {
        signal: request.signal,
      }),
    ]);

    return NextResponse.json(
      {
        ok: true,
        consent: consentData,
        status: statusData,
        skills: skillsData,
        external_send: false,
        fact_write: false,
      },
      { headers: AUTONOMY_NO_STORE_HEADERS },
    );
  } catch (error) {
    return coreAutonomyErrorResponse(error, "读取 RSI 自主演进状态失败");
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
    if (action === "update_consent") {
      if (typeof body.consented !== "boolean") {
        return NextResponse.json({ ok: false, error: "必须明确指定 consented 布尔值" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
      }
      const payload: Record<string, unknown> = { consented: body.consented };
      const actor = optionalString(body.actor, 160);
      if (actor) payload.actor = actor;
      const agreementVersion = optionalString(body.agreement_version, 160);
      if (agreementVersion) payload.agreement_version = agreementVersion;
      if (typeof body.allow_skill_distillation === "boolean") payload.allow_skill_distillation = body.allow_skill_distillation;
      if (typeof body.allow_prompt_tuning === "boolean") payload.allow_prompt_tuning = body.allow_prompt_tuning;
      if (typeof body.purge_derived === "boolean") payload.purge_derived = body.purge_derived;

      const result = await callCoreAutonomyRpc("rsi_consent_update", payload, { signal: request.signal });
      return NextResponse.json({ ok: true, result }, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    if (action === "distill") {
      const rawTurns = Array.isArray(body.turns) ? body.turns : [];
      const turns = rawTurns
        .slice(0, 30)
        .map((entry) => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
          const raw = entry as Record<string, unknown>;
          const userMessage = optionalString(raw.user_message, 2000);
          if (!userMessage) return null;
          const turn: Record<string, unknown> = { user_message: userMessage };
          const domain = optionalString(raw.intent_domain, 160);
          if (domain) turn.intent_domain = domain;
          const assistantSummary = optionalString(raw.assistant_summary, 600);
          if (assistantSummary) turn.assistant_summary = assistantSummary;
          if (typeof raw.retried === "boolean") turn.retried = raw.retried;
          if (typeof raw.tool_failed === "boolean") turn.tool_failed = raw.tool_failed;
          if (typeof raw.accepted_artifact === "boolean") turn.accepted_artifact = raw.accepted_artifact;
          return turn;
        })
        .filter((item): item is Record<string, unknown> => item !== null);
      if (turns.length === 0) {
        return NextResponse.json({ ok: false, error: "turns 不能为空" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
      }
      const payload: Record<string, unknown> = { turns };
      const sessionId = optionalString(body.session_id, 160);
      if (sessionId) payload.session_id = sessionId;

      const result = await callCoreAutonomyRpc("rsi_conversation_distill", payload, { signal: request.signal });
      if (result && typeof result === "object" && result.status === "distilled") {
        const mirroredCues: string[] = [];
        let inferredCat = "global";
        for (const t of turns) {
          const extracted = extractExplicitChatPreferenceCues(t.user_message);
          if (extracted.cues.length > 0) {
            if (inferredCat === "global" && extracted.category !== "global") {
              inferredCat = extracted.category;
            }
            mirroredCues.push(...extracted.cues);
          }
        }
        if (mirroredCues.length > 0) {
          void emitL5ImplicitFeedback({
            source: "rsi_mirror",
            category: inferredCat,
            runId: sessionId || undefined,
            feedbackText: mirroredCues.slice(0, 4).join("；"),
          }).catch(() => {});
        }
      }
      return NextResponse.json({ ok: true, result }, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    if (action === "run_cycle") {
      const payload: Record<string, unknown> = {};
      const objective = optionalString(body.objective, 160);
      if (objective) payload.objective = objective;
      if (Array.isArray(body.surfaces)) {
        const surfaces = body.surfaces
          .map((s) => optionalString(s, 40))
          .filter((s): s is string => Boolean(s && ALLOWED_SURFACES.has(s)))
          .slice(0, 4);
        if (surfaces.length > 0) payload.surfaces = surfaces;
      }
      if (typeof body.auto_promote_safe_surfaces === "boolean") {
        payload.auto_promote_safe_surfaces = body.auto_promote_safe_surfaces;
      }
      const crawlerBlockRate = optionalUnitNumber(body.crawler_block_rate);
      if (crawlerBlockRate !== undefined) payload.crawler_block_rate = crawlerBlockRate;
      const l5DismissalRate = optionalUnitNumber(body.l5_dismissal_rate);
      if (l5DismissalRate !== undefined) payload.l5_dismissal_rate = l5DismissalRate;
      const l5AvgError = optionalUnitNumber(body.l5_avg_prediction_error);
      if (l5AvgError !== undefined) payload.l5_avg_prediction_error = l5AvgError;

      const result = await callCoreAutonomyRpc("rsi_cycle_run", payload, {
        signal: request.signal,
        timeoutMs: 45_000,
      });
      return NextResponse.json({ ok: true, result }, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    if (action === "promote") {
      const candidateId = optionalString(body.candidate_id, 160);
      if (!candidateId) {
        return NextResponse.json({ ok: false, error: "缺少 candidate_id" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
      }
      const payload: Record<string, unknown> = { candidate_id: candidateId };
      const actor = optionalString(body.actor, 160);
      if (actor) payload.actor = actor;
      const result = await callCoreAutonomyRpc("rsi_candidate_promote", payload, { signal: request.signal });
      return NextResponse.json({ ok: true, result }, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    if (action === "rollback") {
      const candidateId = optionalString(body.candidate_id, 160);
      if (!candidateId) {
        return NextResponse.json({ ok: false, error: "缺少 candidate_id" }, { status: 400, headers: AUTONOMY_NO_STORE_HEADERS });
      }
      const payload: Record<string, unknown> = { candidate_id: candidateId };
      const reason = optionalString(body.reason, 240);
      if (reason) payload.reason = reason;
      const actor = optionalString(body.actor, 160);
      if (actor) payload.actor = actor;
      const result = await callCoreAutonomyRpc("rsi_candidate_rollback", payload, { signal: request.signal });
      return NextResponse.json({ ok: true, result }, { headers: AUTONOMY_NO_STORE_HEADERS });
    }

    return NextResponse.json(
      { ok: false, error: "不支持的操作类型（支持 update_consent / distill / run_cycle / promote / rollback）" },
      { status: 400, headers: AUTONOMY_NO_STORE_HEADERS },
    );
  } catch (error) {
    return coreAutonomyErrorResponse(error, "RSI 自主演进操作失败");
  }
}
