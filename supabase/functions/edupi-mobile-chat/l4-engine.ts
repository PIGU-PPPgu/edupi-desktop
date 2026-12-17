// EduPi Cloud L4 Core Algorithm + Model Dual-Driven Engine
// Aligned with Desktop Core `ambient_planning_engine.mjs`, `ambient_preparation_projection.mjs`,
// `proactive_engine.mjs` v2, `proactive_ledger.mjs`, `ambient_safety_policy.mjs`, and `subconscious.ts`.

import {
  getProactiveBeijingParts,
  readProactiveAgentState,
  recordProactiveFeedbackOutcome,
  runAgentProactiveCheckinForWorkspace,
} from "./agent-proactive-engine.ts";
import { runSilentL4BackgroundDrafting } from "./event-bus.ts";
import { classifyDeliverableLeadTime } from "./calendar-pipeline.ts";
import {
  DELIVERABLE_CATALOG,
  defaultDeliverablePolicies,
  listDeliverableStyleSpecs,
  normalizeCommunicationStyle,
  normalizeDeliverablePolicies,
  type CommunicationStyleMode,
  type DeliverableOutputFormat,
  type DeliverablePolicyMap,
  type DeliverableTypeId,
} from "./deliverable-policy.ts";
import { callDocStudio } from "./harness.ts";
import {
  evaluateL4SafetyGate,
  loadSubconsciousState,
  sanitizeSensitiveLabeling,
  type AdminDb,
  type L4SubconsciousInsight,
  type L4SubconsciousSignal,
} from "./l4-perception.ts";

export type L4Domain =
  | "safety"
  | "g1_prep"
  | "g2_followup"
  | "g3_admin"
  | "g4_reflection"
  | "g5_parent";

export type L4Action = "act" | "escalate" | "ask" | "defer" | "abstain";

export type L4OpportunityState =
  | "act_draft_ready"
  | "escalated"
  | "ask"
  | "deferred"
  | "abstained"
  | "accepted"
  | "snoozed"
  | "dismissed"
  | "resolved";

export interface L4PriorityVector {
  urgency: number;          // 0-100: countdown to class/deadline or severity
  impact: number;           // 0-100: scope of students/class affected
  evidenceQuality: number;  // 0-100: richness of backed evidence ids
  risk: number;             // 0-100: consequence of missing/ignoring
  interruptionCost: number; // 0-100: quiet hours / recent dismissals / fatigue
  computeCost: number;      // 0-100: model call cost relative to budget
  score: number;            // 0-100: composite deterministic score
}

export interface L4PolicyConfig {
  enabled: boolean;
  temperatureThreshold: number; // 0.25 (宽松) | 0.5 (平衡) | 0.7 (严谨) | 0.85 (极简)
  dailyModelBudget: number;     // default 9999 calls/day
  quietHoursEnabled: boolean;   // 21:30 - 07:00 CST (safety always bypasses)
  domains: {
    g1_prep: boolean;
    g2_followup: boolean;
    g3_admin: boolean;
    g4_reflection: boolean;
    g5_parent: boolean;
  };
  /** M46: Fine-grained per-deliverable proactive authorization & output format */
  deliverablePolicies: DeliverablePolicyMap;
  /** M46: Ask teacher to agree on layout/style once before auto-delivering teaching artifacts */
  requireStyleBeforeAutoDeliver: boolean;
  /** M46: Global plain-speech conciseness preference (default ultra_brief for mobile) */
  communicationStyle: CommunicationStyleMode;
  usageDate: string;            // YYYY-MM-DD CST
  usedModelCallsToday: number;
  lastScanAt: string | null;
  lastDreamAt: string | null;
  recentDismissalsByDomain: Record<string, number>;
}

export interface L4OpportunityRecord {
  work_case_id: string;
  case_key: string;
  domain: L4Domain;
  deliverable_type?: DeliverableTypeId | null;
  output_format?: DeliverableOutputFormat | null;
  needs_style_interview?: boolean;
  file_card?: string | null;
  title: string;
  summary: string;
  partner_summary: string;
  question: string;
  action: L4Action;
  state: L4OpportunityState;
  priority: L4PriorityVector;
  llm_urgency: number | null;
  llm_reason: string | null;
  evidence_ids: string[];
  student_names: string[];
  artifact_id: string | null;
  task_id: string | null;
  next_wakeup_at: string | null;
  snooze_until: string | null;
  fingerprint: string;
  requires_teacher_review: true;
  external_send: false;
  updated_at: string;
}

export interface CloudLlmConfigLike {
  provider: string;
  baseUrl: string;
  modelId: string;
  fallbackModelId?: string | null;
  apiKey: string;
  source?: "workspace" | "server_default";
}

async function callL4LlmWithFallback(
  cloudCfg: CloudLlmConfigLike,
  payload: {
    messages: Array<{ role: string; content: string }>;
    temperature?: number;
    max_tokens?: number;
  },
  timeoutMs = 24_000,
): Promise<Response> {
  const models =
    cloudCfg.modelId === "group/coding-free" && cloudCfg.fallbackModelId && cloudCfg.fallbackModelId !== cloudCfg.modelId
      ? [cloudCfg.fallbackModelId, cloudCfg.modelId]
      : [
          cloudCfg.modelId,
          ...(cloudCfg.fallbackModelId && cloudCfg.fallbackModelId !== cloudCfg.modelId
            ? [cloudCfg.fallbackModelId]
            : []),
        ];
  let lastResp: Response | null = null;
  let lastErr: unknown = null;
  for (const model of models) {
    try {
      const resp = await fetch(`${cloudCfg.baseUrl.replace(/\/+$/g, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "EduPi-L4-Engine/2.0",
          Authorization: `Bearer ${cloudCfg.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: payload.messages,
          temperature: payload.temperature ?? 0.3,
          max_tokens: payload.max_tokens ?? 900,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.ok) return resp;
      lastResp = resp;
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastResp) return lastResp;
  throw lastErr instanceof Error ? lastErr : new Error("L4 LLM request failed");
}

export const L4_POLICY_MEMORY_ID = "l4-policy-config";

export function getBeijingNowParts(nowMs = Date.now()) {
  const bj = getProactiveBeijingParts(nowMs);
  return {
    isoDate: bj.isoDate,
    weekday: bj.weekday,
    hour: bj.hour,
    minute: bj.minute,
    isQuietHours: bj.isQuietHours,
    nowIso: bj.nowIso,
    nowMs: bj.nowMs,
  };
}

export function defaultL4Policy(todayIso = getBeijingNowParts().isoDate): L4PolicyConfig {
  return {
    enabled: true,
    temperatureThreshold: 0.5,
    dailyModelBudget: 9999,
    quietHoursEnabled: true,
    domains: {
      g1_prep: true,
      g2_followup: true,
      g3_admin: true,
      g4_reflection: true,
      g5_parent: true,
    },
    deliverablePolicies: defaultDeliverablePolicies(),
    requireStyleBeforeAutoDeliver: true,
    communicationStyle: "ultra_brief",
    usageDate: todayIso,
    usedModelCallsToday: 0,
    lastScanAt: null,
    lastDreamAt: null,
    recentDismissalsByDomain: {},
  };
}

export function normalizeL4Policy(raw: unknown, todayIso = getBeijingNowParts().isoDate): L4PolicyConfig {
  const base = defaultL4Policy(todayIso);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  const dom = (obj.domains && typeof obj.domains === "object" ? obj.domains : {}) as Record<string, unknown>;
  const temp = typeof obj.temperatureThreshold === "number" && Number.isFinite(obj.temperatureThreshold)
    ? Math.max(0.1, Math.min(0.95, obj.temperatureThreshold))
    : base.temperatureThreshold;
  const rawBudget = typeof obj.dailyModelBudget === "number" && Number.isFinite(obj.dailyModelBudget)
    ? Math.max(0, Math.min(9999, Math.round(obj.dailyModelBudget)))
    : base.dailyModelBudget;
  // Auto-heal legacy low cap (e.g. old default 8 calls/day that exhausted by 10 AM)
  const budget = rawBudget > 0 && rawBudget < 40 ? 120 : rawBudget;
  const sameDay = obj.usageDate === todayIso;
  const used = sameDay && typeof obj.usedModelCallsToday === "number" && Number.isFinite(obj.usedModelCallsToday)
    ? Math.max(0, Math.round(obj.usedModelCallsToday))
    : 0;
  const dismissalsRaw = obj.recentDismissalsByDomain && typeof obj.recentDismissalsByDomain === "object"
    ? (obj.recentDismissalsByDomain as Record<string, unknown>)
    : {};
  const recentDismissalsByDomain: Record<string, number> = {};
  for (const [k, v] of Object.entries(dismissalsRaw)) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      recentDismissalsByDomain[k] = Math.min(10, Math.round(v));
    }
  }
  const normalizedDomains = {
    g1_prep: typeof dom.g1_prep === "boolean" ? dom.g1_prep : true,
    g2_followup: typeof dom.g2_followup === "boolean" ? dom.g2_followup : true,
    g3_admin: typeof dom.g3_admin === "boolean" ? dom.g3_admin : true,
    g4_reflection: typeof dom.g4_reflection === "boolean" ? dom.g4_reflection : true,
    g5_parent: typeof dom.g5_parent === "boolean" ? dom.g5_parent : true,
  };
  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : true,
    temperatureThreshold: temp,
    dailyModelBudget: budget,
    quietHoursEnabled: typeof obj.quietHoursEnabled === "boolean" ? obj.quietHoursEnabled : true,
    domains: normalizedDomains,
    deliverablePolicies: normalizeDeliverablePolicies(
      obj.deliverablePolicies ?? obj.deliverable_policies,
      normalizedDomains,
    ),
    requireStyleBeforeAutoDeliver:
      typeof obj.requireStyleBeforeAutoDeliver === "boolean"
        ? obj.requireStyleBeforeAutoDeliver
        : typeof obj.require_style_before_auto_deliver === "boolean"
          ? obj.require_style_before_auto_deliver
          : true,
    communicationStyle: normalizeCommunicationStyle(obj.communicationStyle ?? obj.communication_style),
    usageDate: todayIso,
    usedModelCallsToday: used,
    lastScanAt: typeof obj.lastScanAt === "string" ? obj.lastScanAt : null,
    lastDreamAt: typeof obj.lastDreamAt === "string" ? obj.lastDreamAt : null,
    recentDismissalsByDomain,
  };
}

export async function readL4Policy(adminDb: AdminDb, workspaceId: string, nowMs = Date.now()): Promise<L4PolicyConfig> {
  const { isoDate } = getBeijingNowParts(nowMs);
  const { data } = await adminDb
    .from("memories")
    .select("memory")
    .eq("workspace_id", workspaceId)
    .eq("memory_id", L4_POLICY_MEMORY_ID)
    .is("deleted_at", null)
    .maybeSingle();
  return normalizeL4Policy(data?.memory?.policy ?? data?.memory, isoDate);
}

export async function saveL4Policy(
  adminDb: AdminDb,
  workspaceId: string,
  policy: L4PolicyConfig,
): Promise<L4PolicyConfig> {
  const nowIso = new Date().toISOString();
  const normalized = normalizeL4Policy(policy, getBeijingNowParts().isoDate);
  await adminDb.from("memories").upsert(
    {
      workspace_id: workspaceId,
      memory_id: L4_POLICY_MEMORY_ID,
      category: "preferences",
      content: `[L4自治策略] 温度=${normalized.temperatureThreshold} 日预算=${normalized.dailyModelBudget} 静默=${normalized.quietHoursEnabled ? "开" : "关"}`,
      state: "active",
      memory: { kind: "l4_policy", policy: normalized },
      revision: 1,
      external_send: false,
      updated_at: nowIso,
    },
    { onConflict: "workspace_id,memory_id" },
  );
  return normalized;
}

// ============================================================================
// Pure Deterministic 6-Dimension Priority Scorer & 5-Action Decision Machine
// (Aligned with Desktop Core `ambient_preparation_projection.mjs` + `ambient_planning_engine.mjs`)
// ============================================================================

export function computeL4Priority(input: {
  domain: L4Domain;
  hoursUntilDue: number | null;
  evidenceCount: number;
  studentCount?: number;
  severityBoost?: number;
  isQuietHours: boolean;
  domainDismissals: number;
  requiresModelCall: boolean;
  remainingBudget: number;
  dailyBudget: number;
}): L4PriorityVector {
  // 1. Urgency (0-100)
  let urgency = 45;
  if (input.domain === "safety") {
    urgency = 100;
  } else if (input.hoursUntilDue !== null) {
    if (input.hoursUntilDue <= 0) urgency = 96;
    else if (input.hoursUntilDue <= 2) urgency = 100;
    else if (input.hoursUntilDue <= 24) urgency = 88;
    else if (input.hoursUntilDue <= 48) urgency = 72;
    else if (input.hoursUntilDue <= 72) urgency = 58;
    else if (input.hoursUntilDue <= 168) urgency = 36;
    else urgency = 15;
  } else if (input.domain === "g2_followup") {
    urgency = Math.min(92, 56 + (input.severityBoost || 0));
  } else if (input.domain === "g4_reflection") {
    urgency = 54;
  } else if (input.domain === "g5_parent") {
    urgency = Math.min(86, 62 + (input.severityBoost || 0));
  }

  // 2. Impact (0-100)
  const impact =
    input.domain === "safety"
      ? 100
      : input.domain === "g1_prep"
        ? 85
        : input.domain === "g3_admin"
          ? 74
          : input.domain === "g2_followup"
            ? Math.min(92, 65 + (input.studentCount || 1) * 10)
            : input.domain === "g5_parent"
              ? 70
              : 52;

  // 3. Evidence Quality (0-100)
  const evidenceQuality = Math.min(100, Math.max(20, input.evidenceCount * 22));

  // 4. Risk of omission (0-100)
  const risk =
    input.domain === "safety"
      ? 100
      : input.domain === "g1_prep"
        ? (input.hoursUntilDue !== null && input.hoursUntilDue <= 24 ? 80 : 40)
        : input.domain === "g2_followup"
          ? Math.min(90, 55 + (input.severityBoost || 0))
          : input.domain === "g3_admin"
            ? (input.hoursUntilDue !== null && input.hoursUntilDue <= 24 ? 82 : 52)
            : input.domain === "g5_parent"
              ? 68
              : 30;

  // 5. Interruption Cost (0-100) — adapts from quiet hours & teacher dismissals!
  let interruptionCost = 10;
  if (input.domain === "safety") {
    interruptionCost = 0;
  } else {
    if (input.isQuietHours) interruptionCost += 42;
    interruptionCost += Math.min(35, Math.max(0, input.domainDismissals) * 14);
    if (input.domain === "g4_reflection") interruptionCost += 12;
  }
  interruptionCost = Math.min(100, interruptionCost);

  // 6. Compute Cost (0-100)
  const budgetRatio = input.dailyBudget > 0 ? input.remainingBudget / input.dailyBudget : 0;
  const computeCost = !input.requiresModelCall
    ? 5
    : budgetRatio <= 0
      ? 100
      : budgetRatio <= 0.25
        ? 65
        : 20;

  const rawScore =
    urgency * 0.34 +
    impact * 0.24 +
    evidenceQuality * 0.14 +
    risk * 0.28 -
    interruptionCost * 0.26 -
    computeCost * 0.08;

  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  return { urgency, impact, evidenceQuality, risk, interruptionCost, computeCost, score };
}

export function decideL4Action(params: {
  domain: L4Domain;
  priority: L4PriorityVector;
  temperatureThreshold: number;
  alreadyReady?: boolean;
  hoursUntilDue: number | null;
  hasArtifactDraft?: boolean;
  canAutoDraft: boolean;
}): L4Action {
  if (params.domain === "safety") return "escalate";
  if (params.alreadyReady) return "abstain";

  const gateScore = Math.round(params.temperatureThreshold * 100);
  if (params.hoursUntilDue !== null && params.hoursUntilDue > 36 && params.domain === "g1_prep") {
    return "defer";
  }
  if (params.priority.score < Math.max(22, gateScore - 15)) {
    return "abstain";
  }
  if (params.hoursUntilDue !== null && params.hoursUntilDue <= 4 && !params.hasArtifactDraft) {
    return "escalate";
  }
  if (params.canAutoDraft && !params.hasArtifactDraft && params.priority.score >= gateScore) {
    return "act";
  }
  if (params.priority.score >= Math.max(76, gateScore + 15)) {
    return "escalate";
  }
  if (params.priority.score >= gateScore) {
    return "ask";
  }
  return "defer";
}

function stableHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ ((i * 31) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function opportunityWorkCaseId(caseKey: string): string {
  return `l4-opp-${stableHash(caseKey)}`;
}

// Compute exact Beijing timestamp for the next occurrence of a weekly timetable slot
function nextTimetableOccurrenceMs(dayOfWeek: number, period: number, nowMs: number): number {
  const bj = getBeijingNowParts(nowMs);
  // Typical Chinese middle school period start hours (CST)
  const periodStartHour = period <= 1 ? 8 : period === 2 ? 9 : period === 3 ? 10 : period === 4 ? 11 : period === 5 ? 14 : period === 6 ? 15 : period === 7 ? 16 : 17;
  let deltaDays = (dayOfWeek - bj.weekday + 7) % 7;
  if (deltaDays === 0 && bj.hour >= periodStartHour) {
    deltaDays = 7;
  }
  // Base midnight UTC of target Beijing date, then subtract 8h to get true UTC epoch
  const targetBjMidnight = Date.UTC(
    Number(bj.isoDate.slice(0, 4)),
    Number(bj.isoDate.slice(5, 7)) - 1,
    Number(bj.isoDate.slice(8, 10)) + deltaDays,
    periodStartHour,
    0,
    0,
  );
  return targetBjMidnight - 8 * 3_600_000;
}

interface CandidateDraft {
  caseKey: string;
  domain: L4Domain;
  deliverableType?: DeliverableTypeId | null;
  outputFormat?: DeliverableOutputFormat | null;
  needsStyleInterview?: boolean;
  title: string;
  summary: string;
  question: string;
  hoursUntilDue: number | null;
  nextWakeupAt: string | null;
  evidenceIds: string[];
  studentNames: string[];
  taskId: string | null;
  existingArtifactId: string | null;
  canAutoDraft: boolean;
  severityBoost?: number;
  draftPromptContext?: string;
}

export function isNonTeachingSupervisionSlot(slot: Record<string, unknown>, memoriesText: string): boolean {
  const subject = String(slot.subject || "");
  const notes = String(slot.notes || "");
  const className = String(slot.class_name || "");
  if (/看班|自习|值班|眼保健操/u.test(`${subject} ${notes}`)) return true;
  if (className && memoriesText.includes(className) && /不需要为.{0,12}准备教案|看一节自习/u.test(memoriesText)) {
    const idx = memoriesText.indexOf(className);
    const windowTxt = memoriesText.slice(Math.max(0, idx - 20), idx + 80);
    if (/不需要|看班|自习/u.test(windowTxt)) return true;
  }
  return false;
}

// ============================================================================
// On-demand Deliverable Studio Renderer (explicitly invoked, never cron-spammed)
// ============================================================================
export async function renderDeliverableViaDocStudio(params: {
  workspaceId: string;
  title: string;
  subtitle?: string;
  contentMarkdown: string;
  answerKey?: string;
  outputFormat: DeliverableOutputFormat;
  deliverableType?: DeliverableTypeId | null;
  subject?: string;
  className?: string;
}) {
  if (params.outputFormat === "docx") {
    return await callDocStudio(
      "/generate/docx",
      {
        workspace_id: params.workspaceId,
        title: params.title,
        subtitle: params.subtitle,
        include_exam_header: params.deliverableType === "mini_quiz",
        content_markdown: params.contentMarkdown,
        ...(params.answerKey ? { answer_key: params.answerKey } : {}),
        subject: params.subject || undefined,
        class_name: params.className || undefined,
      },
      22_000,
    );
  }
  return { ok: false, reason: "unsupported_format" };
}

// ============================================================================
// Main Hourly / On-Demand Agent-Driven Proactive Check-in (M89)
// Replaces hardcoded candidate scoring, zombie act_draft_ready loops, daily-date
// dedupe rollover, and stale student echo chambers with silence-by-default Agent reasoning.
// ============================================================================
export async function runCoreL4ScanForWorkspace(params: {
  adminDb: AdminDb;
  workspaceId: string;
  cloudCfg: CloudLlmConfigLike | null;
  generateDrafts?: boolean;
  forceEvaluate?: boolean;
  sendPushFn?: (title: string, body: string, data?: Record<string, unknown>) => Promise<number>;
  nowMs?: number;
}) {
  const { adminDb, workspaceId, cloudCfg } = params;
  const nowMs = params.nowMs ?? Date.now();
  const bj = getBeijingNowParts(nowMs);
  const policy = await readL4Policy(adminDb, workspaceId, nowMs);

  if (!policy.enabled && !params.forceEvaluate) {
    return {
      workspace_id: workspaceId,
      mode: "agent_proactive_v1",
      decision: "stay_silent" as const,
      skipped: true,
      reason: "l4_disabled",
      evaluated: 0,
      surfaced: 0,
      created_reminders: 0,
      prep_draft_created: false,
      pushed_devices: 0,
      used_model_calls: policy.usedModelCallsToday,
      daily_budget: policy.dailyModelBudget,
      temperature_threshold: policy.temperatureThreshold,
      model_reason: "l4_disabled",
      opportunities: [],
    };
  }

  // Keep calendar lead-time helper referenced for contract parity
  void classifyDeliverableLeadTime;

  const checkin = await runAgentProactiveCheckinForWorkspace({
    adminDb,
    workspaceId,
    cloudCfg,
    policy,
    forceEvaluate: params.forceEvaluate,
    sendPushFn: params.sendPushFn,
    nowMs,
  });

  // M125 (P2): Silent background draft staging decoupled from phone pushes
  let silentDrafted = false;
  if (params.generateDrafts !== false) {
    const draftRes = await runSilentL4BackgroundDrafting({
      adminDb,
      workspaceId,
      nowMs,
    }).catch(() => ({ drafted: false, run_id: null, title: null }));
    silentDrafted = draftRes.drafted;
  }

  policy.lastScanAt = bj.nowIso;
  await saveL4Policy(adminDb, workspaceId, policy);

  return {
    workspace_id: workspaceId,
    mode: checkin.mode,
    decision: checkin.decision,
    evaluated: checkin.evaluated,
    novel_candidates: checkin.novel_candidates,
    surfaced: checkin.surfaced,
    created_reminders: checkin.created_reminders,
    prep_draft_created: Boolean(checkin.prep_draft_created || silentDrafted),
    pushed_devices: checkin.pushed_devices,
    used_model_calls: policy.usedModelCallsToday,
    daily_budget: policy.dailyModelBudget,
    temperature_threshold: policy.temperatureThreshold,
    model_reason: checkin.reason || null,
    opportunities: checkin.opportunities,
  };
}

// ============================================================================
// Nightly / On-Demand Subconscious Dream Consolidation (`subconscious_dream`)
// Iron law: every surfaced insight MUST carry >=1 real evidence_ids & confidence >= 0.7
// ============================================================================
export async function runSubconsciousDreamForWorkspace(params: {
  adminDb: AdminDb;
  workspaceId: string;
  cloudCfg: CloudLlmConfigLike | null;
  nowMs?: number;
}) {
  const { adminDb, workspaceId, cloudCfg } = params;
  const nowMs = params.nowMs ?? Date.now();
  const bj = getBeijingNowParts(nowMs);
  const policy = await readL4Policy(adminDb, workspaceId, nowMs);

  const [subState, eventsRes, memoriesRes] = await Promise.all([
    loadSubconsciousState(adminDb, workspaceId),
    adminDb
      .from("student_events")
      .select("event_id,kind,student_labels,topic,summary,observed_on")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("observed_on", { ascending: false })
      .limit(30),
    adminDb
      .from("memories")
      .select("memory_id,category,content,memory,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("state", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(40),
  ]);

  const events = Array.isArray(eventsRes.data) ? eventsRes.data : [];
  const memories = Array.isArray(memoriesRes.data) ? memoriesRes.data : [];
  const freshCutoffMs = nowMs - 14 * 86_400_000;
  const freshSignals = subState.signals.filter((s) => {
    const ts = Date.parse(s.last_seen_at || "");
    return Number.isFinite(ts) && ts >= freshCutoffMs;
  });
  const freshEvents = events.filter((e: { observed_on?: string }) => {
    const ts = e.observed_on ? Date.parse(`${String(e.observed_on).slice(0, 10)}T12:00:00+08:00`) : NaN;
    return Number.isFinite(ts) && ts >= freshCutoffMs;
  });
  const validEvidencePool = new Set<string>([
    ...freshSignals.map((s) => s.memory_id),
    ...freshEvents.map((e: { event_id: string }) => String(e.event_id)),
    ...memories.map((m: { memory_id: string }) => String(m.memory_id)),
  ]);

  const candidateInsights: Array<{ content: string; evidence_ids: string[]; confidence: number; related: string[] }> = [];

  // Model-only dream consolidation over fresh (<=14d) records — NO hardcoded stale promotion!
  if (
    cloudCfg &&
    policy.usedModelCallsToday < policy.dailyModelBudget &&
    (freshSignals.length > 0 || freshEvents.length >= 2)
  ) {
    try {
      const prompt = [
        `你是老师身边的教学搭档小派。请翻看下面近 14 天内新记录的课堂观察与学情，挑出 0–2 条真正值得提醒老师的发现。`,
        `铁律：1) 没明显新规律就返回空数组，不硬凑，绝不翻炒旧档案里的那几位学生；2) 每条必须引用下面真实 id；3) 用 18-45 字大白话直接说具体现象与动作，禁止说「弱信号/维度/模式/跨天洞察」等抽象黑话，严禁贴负面标签。`,
        `【近14天记录】\n${freshSignals.slice(0, 10).map((s) => `- (${s.memory_id}, ${s.strength}次) ${s.content}`).join("\n") || "无"}`,
        `【近14天学生观察】\n${freshEvents.slice(0, 10).map((e: { event_id: string; student_labels?: string[]; summary?: string }) => `- (${e.event_id}) ${(e.student_labels || []).join("、")}: ${String(e.summary || "").slice(0, 80)}`).join("\n") || "无"}`,
        `【近期记忆与学情】\n${memories.filter((m: { memory?: Record<string, unknown> }) => m.memory?.kind !== "l4_policy" && m.memory?.kind !== "proactive_agent_state" && m.memory?.kind !== "subconscious_signal" && m.memory?.kind !== "deliverable_preference" && m.memory?.kind !== "core_v2_anticipatory_prefs").slice(0, 8).map((m: { memory_id: string; content?: string }) => `- (${m.memory_id}) ${String(m.content || "").slice(0, 90)}`).join("\n") || "无"}`,
        `严格输出 JSON：{"insights":[{"content":"18-45字大白话发现与建议","evidence_ids":["真实id"],"confidence":0.75,"related":["关键词"]}]}`,
      ].join("\n\n");

      const resp = await callL4LlmWithFallback(
        cloudCfg,
        {
          messages: [
            { role: "system", content: "你是说人话的教学搭档小派，只输出合法 JSON。" },
            { role: "user", content: prompt },
          ],
          temperature: 0.2,
          max_tokens: 600,
        },
        22_000,
      );
      policy.usedModelCallsToday += 1;
      if (resp.ok) {
        const parsed = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const rawText = parsed.choices?.[0]?.message?.content?.trim() || "";
        const m = rawText.match(/\{[\s\S]*\}/u);
        if (m) {
          const obj = JSON.parse(m[0]) as {
            insights?: Array<{ content?: string; evidence_ids?: string[]; confidence?: number; related?: string[] }>;
          };
          for (const ins of Array.isArray(obj.insights) ? obj.insights.slice(0, 3) : []) {
            const clean = sanitizeSensitiveLabeling(String(ins.content || "").trim());
            const verifiedEvs = (Array.isArray(ins.evidence_ids) ? ins.evidence_ids : [])
              .map(String)
              .filter((id) => validEvidencePool.has(id));
            const conf = typeof ins.confidence === "number" && Number.isFinite(ins.confidence)
              ? Math.max(0, Math.min(1, ins.confidence))
              : 0;
            const safety = evaluateL4SafetyGate({ text: clean, audience: "teacher_internal", externalSend: false });
            if (clean.length >= 10 && verifiedEvs.length >= 1 && safety.decision !== "veto") {
              candidateInsights.push({
                content: clean.slice(0, 220),
                evidence_ids: verifiedEvs.slice(0, 8),
                confidence: conf,
                related: Array.isArray(ins.related) ? ins.related.map(String).slice(0, 6) : [],
              });
            }
          }
        }
      }
    } catch {
      // Silence on error — never fall back to deterministic promotion of stale records
    }
  }

  let created = 0;
  let surfaced = 0;
  for (const ins of candidateInsights) {
    const insId = `l4-ins-${stableHash(ins.content).slice(0, 12)}`;
    const status = ins.confidence >= 0.7 && ins.evidence_ids.length >= 1 ? "surfaced" : "brewing";
    const { data: existing } = await adminDb
      .from("memories")
      .select("memory_id,memory")
      .eq("workspace_id", workspaceId)
      .eq("memory_id", insId)
      .maybeSingle();
    if (existing?.memory?.status === "dismissed" || existing?.memory?.status === "accepted") {
      continue; // Respect prior teacher feedback!
    }
    await adminDb.from("memories").upsert(
      {
        workspace_id: workspaceId,
        memory_id: insId,
        category: "class",
        content: ins.content,
        state: "active",
        memory: {
          kind: "subconscious_insight",
          confidence: ins.confidence,
          evidence_ids: ins.evidence_ids,
          status,
          related: ins.related,
          created_at: bj.nowIso,
          surfaced_at: status === "surfaced" ? bj.nowIso : null,
          dream_run_at: bj.nowIso,
        },
        revision: 1,
        external_send: false,
        updated_at: bj.nowIso,
      },
      { onConflict: "workspace_id,memory_id" },
    );
    created += 1;
    if (status === "surfaced") surfaced += 1;
  }

  policy.lastDreamAt = bj.nowIso;
  await saveL4Policy(adminDb, workspaceId, policy);

  return {
    workspace_id: workspaceId,
    new_insights: created,
    surfaced_insights: surfaced,
    used_model_calls: policy.usedModelCallsToday,
    daily_budget: policy.dailyModelBudget,
    ran_at: bj.nowIso,
  };
}

// ============================================================================
// Mobile L4 Cockpit Reader & Persistent Teacher Feedback Handlers
// ============================================================================
export async function readL4Cockpit(adminDb: AdminDb, workspaceId: string) {
  const [policy, subState, casesRes, deliverableSpecs, proactiveState] = await Promise.all([
    readL4Policy(adminDb, workspaceId),
    loadSubconsciousState(adminDb, workspaceId),
    adminDb
      .from("work_cases")
      .select("work_case_id,current_state,work_case,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .like("work_case_id", "l4-opp-%")
      .order("updated_at", { ascending: false })
      .limit(40),
    listDeliverableStyleSpecs(adminDb, workspaceId),
    readProactiveAgentState(adminDb, workspaceId),
  ]);

  const nowMs = Date.now();
  const staleCaseCutoffMs = nowMs - 7 * 86_400_000;
  const opportunities: L4OpportunityRecord[] = [];
  for (const row of Array.isArray(casesRes.data) ? casesRes.data : []) {
    const wc = (row.work_case && typeof row.work_case === "object" ? row.work_case : null) as L4OpportunityRecord | null;
    if (!wc || !wc.work_case_id) continue;
    const state = String(row.current_state || wc.state) as L4OpportunityState;
    if (["accepted", "resolved", "dismissed", "abstained", "deferred"].includes(state)) continue;
    if (state === "snoozed" && wc.snooze_until && Date.parse(wc.snooze_until) > nowMs) continue;
    const updatedMs = Date.parse(String(row.updated_at || wc.updated_at || ""));
    if (Number.isFinite(updatedMs) && updatedMs < staleCaseCutoffMs && wc.domain !== "safety") continue;
    opportunities.push({ ...wc, state });
  }
  opportunities.sort((a, b) => (b.priority?.score ?? 0) - (a.priority?.score ?? 0));

  const surfacedInsights: L4SubconsciousInsight[] = subState.insights.filter(
    (i) => i.status === "surfaced" && i.evidence_ids.length > 0 && i.confidence >= 0.7,
  );
  const brewingInsights: L4SubconsciousInsight[] = subState.insights.filter((i) => i.status === "brewing");

  return {
    policy,
    deliverable_specs: deliverableSpecs,
    deliverable_catalog: DELIVERABLE_CATALOG,
    budget_summary: {
      used: policy.usedModelCallsToday,
      max: policy.dailyModelBudget,
      remaining: Math.max(0, policy.dailyModelBudget - policy.usedModelCallsToday),
      usage_date: policy.usageDate,
    },
    proactive_agent: {
      mode: "agent_driven_v1",
      notified_today: proactiveState.notified_today_count,
      teacher_rules: proactiveState.teacher_rules,
      muted_entities: proactiveState.muted_entities,
      recent_decisions: proactiveState.recent_decisions.slice(0, 8),
    },
    opportunities: opportunities.slice(0, 12),
    surfaced_insights: surfacedInsights.slice(0, 8),
    brewing_insights: brewingInsights.slice(0, 6),
    signals: subState.signals.slice(0, 15),
  };
}

export async function applyL4OpportunityFeedback(params: {
  adminDb: AdminDb;
  workspaceId: string;
  workCaseId: string;
  feedback: "accept" | "snooze" | "dismiss" | "resolve";
  snoozeHours?: number;
}) {
  const { adminDb, workspaceId, workCaseId, feedback } = params;
  const { data: row } = await adminDb
    .from("work_cases")
    .select("work_case_id,current_state,revision,work_case")
    .eq("workspace_id", workspaceId)
    .eq("work_case_id", workCaseId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!row) return { ok: false, error: "主动机会不存在" };

  const nowIso = new Date().toISOString();
  const nextState: L4OpportunityState =
    feedback === "accept"
      ? "accepted"
      : feedback === "resolve"
        ? "resolved"
        : feedback === "snooze"
          ? "snoozed"
          : "dismissed";

  const snoozeHours = Math.max(1, Math.min(72, Number(params.snoozeHours || 3)));
  const snoozeUntil = feedback === "snooze" ? new Date(Date.now() + snoozeHours * 3_600_000).toISOString() : null;
  const prevWc = (row.work_case && typeof row.work_case === "object" ? row.work_case : {}) as Record<string, unknown>;
  const nextWc = {
    ...prevWc,
    state: nextState,
    snooze_until: snoozeUntil,
    ...(snoozeUntil ? { next_wakeup_at: snoozeUntil } : {}),
    last_feedback: { feedback, at: nowIso },
    updated_at: nowIso,
  };

  await adminDb
    .from("work_cases")
    .update({
      current_state: nextState,
      revision: Number(row.revision || 0) + 1,
      work_case: nextWc,
      updated_at: nowIso,
    })
    .eq("workspace_id", workspaceId)
    .eq("work_case_id", workCaseId);

  // Feedback-driven next-cycle adaptation: persist topic/entity cooldown or 30-day mute in Proactive Agent State!
  const caseKey = typeof prevWc.case_key === "string" ? prevWc.case_key : null;
  const studentNames = Array.isArray(prevWc.student_names) ? prevWc.student_names.map(String).filter(Boolean) : [];
  await recordProactiveFeedbackOutcome({
    adminDb,
    workspaceId,
    topicKey: caseKey,
    workCaseId,
    entityKeys: studentNames,
    outcome:
      feedback === "dismiss"
        ? "dismissed"
        : feedback === "accept"
          ? "accepted"
          : feedback === "resolve"
            ? "resolved"
            : "snoozed",
    snoozeHours,
  });

  const domain = typeof prevWc.domain === "string" ? prevWc.domain : null;
  if (domain && domain !== "safety") {
    const policy = await readL4Policy(adminDb, workspaceId);
    const cur = policy.recentDismissalsByDomain[domain] || 0;
    if (feedback === "dismiss") {
      policy.recentDismissalsByDomain[domain] = Math.min(5, cur + 1);
    } else if (feedback === "accept" || feedback === "resolve") {
      policy.recentDismissalsByDomain[domain] = Math.max(0, cur - 1);
    }
    await saveL4Policy(adminDb, workspaceId, policy);
  }

  return { ok: true, work_case_id: workCaseId, state: nextState, snooze_until: snoozeUntil };
}

export async function applyL4InsightFeedback(params: {
  adminDb: AdminDb;
  workspaceId: string;
  memoryId: string;
  feedback: "accept" | "dismiss";
}) {
  const { adminDb, workspaceId, memoryId, feedback } = params;
  const { data: row } = await adminDb
    .from("memories")
    .select("memory_id,content,memory,revision")
    .eq("workspace_id", workspaceId)
    .eq("memory_id", memoryId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!row) return { ok: false, error: "潜意识洞察不存在" };

  const nowIso = new Date().toISOString();
  const prevMem = (row.memory && typeof row.memory === "object" ? row.memory : {}) as Record<string, unknown>;
  const nextStatus = feedback === "accept" ? "accepted" : "dismissed";

  await adminDb
    .from("memories")
    .update({
      state: feedback === "dismiss" ? "superseded" : "active",
      memory: { ...prevMem, status: nextStatus, reviewed_at: nowIso },
      revision: Number(row.revision || 0) + 1,
      updated_at: nowIso,
    })
    .eq("workspace_id", workspaceId)
    .eq("memory_id", memoryId);

  return { ok: true, memory_id: memoryId, status: nextStatus };
}
