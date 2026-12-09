// EduPi Cloud L4 Core Algorithm + Model Dual-Driven Engine
// Aligned with Desktop Core `ambient_planning_engine.mjs`, `ambient_preparation_projection.mjs`,
// `proactive_engine.mjs` v2, `proactive_ledger.mjs`, `ambient_safety_policy.mjs`, and `subconscious.ts`.

import { classifyDeliverableLeadTime } from "./calendar-pipeline.ts";
import {
  DELIVERABLE_CATALOG,
  DELIVERABLE_CATALOG_MAP,
  defaultDeliverablePolicies,
  listDeliverableStyleSpecs,
  normalizeCommunicationStyle,
  normalizeDeliverablePolicies,
  type CommunicationStyleMode,
  type DeliverableOutputFormat,
  type DeliverablePolicyMap,
  type DeliverableStyleSpec,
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
  const bj = new Date(nowMs + 8 * 3_600_000);
  const isoDate = bj.toISOString().slice(0, 10);
  const jsDay = bj.getUTCDay();
  const weekday = jsDay === 0 ? 7 : jsDay;
  const hour = bj.getUTCHours();
  const minute = bj.getUTCMinutes();
  const isQuietHours = hour > 21 || (hour === 21 && minute >= 30) || hour < 7;
  return { isoDate, weekday, hour, minute, isQuietHours, nowIso: new Date(nowMs).toISOString(), nowMs };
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
  const budget = typeof obj.dailyModelBudget === "number" && Number.isFinite(obj.dailyModelBudget)
    ? Math.max(0, Math.min(9999, Math.round(obj.dailyModelBudget)))
    : base.dailyModelBudget;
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
// Main Hourly / On-Demand Algorithm + Model L4 Scan Engine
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
      skipped: true,
      reason: "l4_disabled",
      evaluated: 0,
      surfaced: 0,
      created_reminders: 0,
      prep_draft_created: false,
      pushed_devices: 0,
      used_model_calls: policy.usedModelCallsToday,
      daily_budget: policy.dailyModelBudget,
    };
  }

  // 1. Collect all 7 live workspace signal sources in parallel
  const [
    inputsRes,
    tasksRes,
    studentsRes,
    eventsRes,
    factsRes,
    memoriesRes,
    artifactsRes,
    workCasesRes,
    subState,
    deliverableSpecs,
  ] = await Promise.all([
    adminDb
      .from("education_inputs")
      .select("input_id,input_kind,payload")
      .eq("workspace_id", workspaceId)
      .in("input_kind", ["timetable", "calendar"])
      .is("deleted_at", null)
      .limit(80),
    adminDb
      .from("tasks")
      .select("task_id,title,stage,due_date,note")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .neq("stage", "done")
      .limit(50),
    adminDb
      .from("student_profiles")
      .select("student_id,name,class_name,profile")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(120),
    adminDb
      .from("student_events")
      .select("event_id,kind,student_ids,student_labels,topic,summary,observed_on")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("observed_on", { ascending: false })
      .limit(40),
    adminDb
      .from("facts")
      .select("fact_id,entity_id,predicate,value,status")
      .eq("workspace_id", workspaceId)
      .in("status", ["candidate", "held"])
      .limit(30),
    adminDb
      .from("memories")
      .select("memory_id,category,content,memory,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("state", "active")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(80),
    adminDb
      .from("artifacts")
      .select("artifact_id,title,task_id,origin,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(40),
    adminDb
      .from("work_cases")
      .select("work_case_id,current_state,work_case,updated_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .like("work_case_id", "l4-opp-%")
      .limit(120),
    loadSubconsciousState(adminDb, workspaceId),
    listDeliverableStyleSpecs(adminDb, workspaceId),
  ]);

  const specByType = new Map<DeliverableTypeId, DeliverableStyleSpec>(
    deliverableSpecs.map((s) => [s.deliverable_type, s]),
  );

  const inputs = Array.isArray(inputsRes.data) ? inputsRes.data : [];
  const tasks = Array.isArray(tasksRes.data) ? tasksRes.data : [];
  const students = Array.isArray(studentsRes.data) ? studentsRes.data : [];
  const events = Array.isArray(eventsRes.data) ? eventsRes.data : [];
  const pendingFacts = Array.isArray(factsRes.data) ? factsRes.data : [];
  const memories = Array.isArray(memoriesRes.data) ? memoriesRes.data : [];
  const artifacts = Array.isArray(artifactsRes.data) ? artifactsRes.data : [];
  const existingCases = new Map<string, { current_state: string; work_case: Record<string, unknown>; updated_at: string }>();
  for (const wc of Array.isArray(workCasesRes.data) ? workCasesRes.data : []) {
    existingCases.set(String(wc.work_case_id), {
      current_state: String(wc.current_state || ""),
      work_case: (wc.work_case && typeof wc.work_case === "object" ? wc.work_case : {}) as Record<string, unknown>,
      updated_at: String(wc.updated_at || ""),
    });
  }

  const allMemoriesText = memories.map((m: { content?: string }) => String(m.content || "")).join("\n");
  const activePriorities = memories.filter((m: { memory?: Record<string, unknown> }) => m.memory?.kind === "teaching_priority" && m.memory?.done !== true);
  const recentReflections = memories.filter((m: { memory?: Record<string, unknown> }) => m.memory?.kind === "lesson_reflection");
  const todayReflectionExists = recentReflections.some(
    (r: { memory?: Record<string, unknown>; updated_at?: string }) =>
      String(r.memory?.reflected_on || r.updated_at || "").slice(0, 10) === bj.isoDate,
  );

  // 2. Build Deterministic Candidate Opportunities across all 6 domains
  const priorityText = activePriorities
    .slice(0, 2)
    .map((p: { content?: string; memory?: Record<string, unknown> }) => String(p.memory?.topic || p.content || "").slice(0, 42))
    .join("；");
  const recentReflectionTexts = recentReflections
    .slice(0, 2)
    .map((r: { content?: string }) => String(r.content || "").slice(0, 120));
  const candidates: CandidateDraft[] = [];

  // (A) Safety signals from subconscious perception (last 6h, never suppressed by quiet hours!)
  for (const sig of subState.signals) {
    if (sig.signal_type !== "safety_alert") continue;
    const ageHours = (nowMs - Date.parse(sig.last_seen_at || bj.nowIso)) / 3_600_000;
    if (!Number.isFinite(ageHours) || ageHours > 12) continue;
    candidates.push({
      caseKey: `safety:${sig.memory_id}`,
      domain: "safety",
      title: `高优安全确认${sig.student_names.length > 0 ? ` · ${sig.student_names.join("、")}` : ""}`,
      summary: sig.content,
      question: "请确认当前安全处置进展，是否需要我协助整理记录或家长沟通要点？",
      hoursUntilDue: 0,
      nextWakeupAt: bj.nowIso,
      evidenceIds: [sig.memory_id, ...sig.evidence_ids],
      studentNames: sig.student_names,
      taskId: null,
      existingArtifactId: null,
      canAutoDraft: false,
    });
  }

  // (B) G1: Proactive Lesson Preparation (next upcoming real teaching slot within 48h!)
  if (policy.domains.g1_prep) {
    const timetableSlots = inputs
      .filter((i: { input_kind?: string }) => i.input_kind === "timetable")
      .map((i: { input_id: string; payload?: Record<string, unknown> }) => ({
        inputId: String(i.input_id),
        payload: (i.payload || {}) as Record<string, unknown>,
      }))
      .filter((s) => !isNonTeachingSupervisionSlot(s.payload, allMemoriesText));

    const upcomingLessons = timetableSlots
      .map((s) => {
        const day = Number(s.payload.day_of_week) || 1;
        const period = Number(s.payload.period) || 1;
        const startMs = nextTimetableOccurrenceMs(day, period, nowMs);
        return {
          ...s,
          startMs,
          startDateIso: new Date(startMs + 8 * 3_600_000).toISOString().slice(0, 10),
          hoursUntil: (startMs - nowMs) / 3_600_000,
          subject: String(s.payload.subject || "数学"),
          className: String(s.payload.class_name || ""),
          period,
        };
      })
      .filter((s) => s.hoursUntil > 0 && s.hoursUntil <= 48)
      .sort((a, b) => a.startMs - b.startMs);

    const nextLesson = upcomingLessons[0];
    if (nextLesson) {
      const evidenceIds = [
        nextLesson.inputId,
        ...activePriorities.slice(0, 2).map((p: { memory_id: string }) => String(p.memory_id)),
        ...recentReflections.slice(0, 2).map((r: { memory_id: string }) => String(r.memory_id)),
      ];
      const dayTag = nextLesson.startDateIso === bj.isoDate ? "今天" : "明天";
      const slotLabel = `${dayTag}第 ${nextLesson.period} 节 ${nextLesson.className} ${nextLesson.subject}`.trim();
      const teachingTypes: DeliverableTypeId[] = ["study_guide", "lesson_plan", "mini_quiz", "ppt_deck"];
      const autoTypes = teachingTypes.filter((t) => policy.deliverablePolicies[t].mode === "auto_deliver");
      const askTypes = teachingTypes.filter((t) => policy.deliverablePolicies[t].mode === "ask_first");
      const targetTypes: DeliverableTypeId[] =
        autoTypes.length > 0
          ? autoTypes.slice(0, 2)
          : askTypes.length > 0
            ? [askTypes[0]]
            : ["lesson_plan"];

      for (const delivType of targetTypes) {
        const meta = DELIVERABLE_CATALOG_MAP[delivType];
        const delivCfg = policy.deliverablePolicies[delivType];
        const spec = specByType.get(delivType);
        const expectedArtId = `prep-l4-${nextLesson.startDateIso}-p${nextLesson.period}-${delivType}`;
        const legacyArtId = `prep-l4-${nextLesson.startDateIso}-p${nextLesson.period}`;
        const existingArt = artifacts.find(
          (a: { artifact_id?: string }) =>
            a.artifact_id === expectedArtId ||
            (delivType === "lesson_plan" && a.artifact_id === legacyArtId),
        );
        const wantsAuto = delivCfg.mode === "auto_deliver";
        const needsStyle = wantsAuto && policy.requireStyleBeforeAutoDeliver && !spec?.configured;
        const canAuto = wantsAuto && !needsStyle;

        candidates.push({
          caseKey: `g1_prep:${nextLesson.startDateIso}:${nextLesson.inputId}:${delivType}`,
          domain: "g1_prep",
          deliverableType: delivType,
          outputFormat: delivCfg.outputFormat,
          needsStyleInterview: needsStyle,
          title: existingArt
            ? `已备好${meta.label} · ${slotLabel}`
            : needsStyle
              ? `先定版式 · ${meta.label}（${slotLabel}）`
              : `${meta.label} · ${slotLabel}`,
          summary: existingArt
            ? `已按你的习惯做好${meta.label}，点开就能看或发微信。`
            : needsStyle
              ? `你开启了「${meta.label}」自动做好。先花 30 秒定下版式，以后每节课我都直接帮你出成品。`
              : priorityText
                ? `还有约 ${Math.max(1, Math.round(nextLesson.hoursUntil))} 小时上课，结合重点「${priorityText}」可备好${meta.label}。`
                : `还有约 ${Math.max(1, Math.round(nextLesson.hoursUntil))} 小时上课，可为你提前做好${meta.label}。`,
          question: existingArt
            ? "成品已放进材料库，现在看看吗？"
            : needsStyle
              ? `现在花 30 秒定一下「${meta.label}」版式？`
              : `要现在按你的习惯做好这份${meta.label}吗？`,
          hoursUntilDue: nextLesson.hoursUntil,
          nextWakeupAt: new Date(Math.max(nowMs + 15 * 60_000, nextLesson.startMs - 2 * 3_600_000)).toISOString(),
          evidenceIds,
          studentNames: [],
          taskId: null,
          existingArtifactId: existingArt ? String(existingArt.artifact_id) : null,
          canAutoDraft: canAuto,
          draftPromptContext: JSON.stringify({
            artifactId: expectedArtId,
            deliverableType: delivType,
            outputFormat: delivCfg.outputFormat,
            slotLabel,
            subject: nextLesson.subject,
            className: nextLesson.className,
            priorityText,
            recentReflections: recentReflections.slice(0, 2).map((r: { content?: string }) => String(r.content || "").slice(0, 120)),
          }),
        });
      }
    }
  }

  // (C) G2: Student Follow-up (chronic error signals / recurring behavior signals / recent mastery drops)
  if (policy.domains.g2_followup) {
    const studentSignalMap = new Map<string, { scoreBoost: number; snippets: string[]; evIds: string[] }>();
    for (const sig of subState.signals) {
      if (!["chronic_error", "behavior_signal"].includes(sig.signal_type) && sig.strength < 2) continue;
      for (const nm of sig.student_names) {
        const cur = studentSignalMap.get(nm) || { scoreBoost: 0, snippets: [], evIds: [] };
        cur.scoreBoost += sig.strength * 10;
        cur.snippets.push(sig.content.slice(0, 64));
        cur.evIds.push(sig.memory_id, ...sig.evidence_ids);
        studentSignalMap.set(nm, cur);
      }
    }
    // Also detect students with >= 2 recent learning/interaction events mentioning weakness/missing homework
    const recentEventCounts = new Map<string, { count: number; evIds: string[]; lastSummary: string }>();
    for (const ev of events) {
      const labels = Array.isArray(ev.student_labels) ? ev.student_labels.map(String) : [];
      const txt = String(ev.summary || "");
      if (!/(错|弱|缺交|讲话|分心|波动|关注|未交|下滑)/u.test(txt)) continue;
      for (const nm of labels) {
        const cur = recentEventCounts.get(nm) || { count: 0, evIds: [], lastSummary: txt.slice(0, 60) };
        cur.count += 1;
        cur.evIds.push(String(ev.event_id));
        recentEventCounts.set(nm, cur);
      }
    }
    for (const [nm, info] of recentEventCounts.entries()) {
      if (info.count >= 2) {
        const cur = studentSignalMap.get(nm) || { scoreBoost: 0, snippets: [], evIds: [] };
        cur.scoreBoost += info.count * 12;
        cur.snippets.push(info.lastSummary);
        cur.evIds.push(...info.evIds);
        studentSignalMap.set(nm, cur);
      }
    }

    const topFollowups = Array.from(studentSignalMap.entries())
      .sort((a, b) => b[1].scoreBoost - a[1].scoreBoost)
      .slice(0, 2);

    for (const [nm, info] of topFollowups) {
      const weekKey = bj.isoDate.slice(0, 7);
      const artId = `followup-l4-${weekKey}-${stableHash(nm).slice(0, 8)}`;
      const existingArt = artifacts.find((a: { artifact_id?: string }) => a.artifact_id === artId);
      const followupPol = policy.deliverablePolicies.student_followup;
      candidates.push({
        caseKey: `g2_followup:${nm}:${weekKey}`,
        domain: "g2_followup",
        deliverableType: "student_followup",
        outputFormat: followupPol.outputFormat,
        title: `跟进一下 · ${nm}`,
        summary: sanitizeSensitiveLabeling(`近期多次记到 ${nm}：${info.snippets.slice(0, 2).join("；")}`),
        question: `要给 ${nm} 出个 10 分钟课后跟进单吗？`,
        hoursUntilDue: 24,
        nextWakeupAt: new Date(nowMs + 4 * 3_600_000).toISOString(),
        evidenceIds: Array.from(new Set(info.evIds)).slice(0, 10),
        studentNames: [nm],
        taskId: null,
        existingArtifactId: existingArt ? String(existingArt.artifact_id) : null,
        canAutoDraft: followupPol.mode === "auto_deliver" && info.scoreBoost >= 24,
        severityBoost: Math.min(30, info.scoreBoost),
        draftPromptContext: JSON.stringify({
          artifactId: artId,
          deliverableType: "student_followup",
          outputFormat: followupPol.outputFormat,
          studentName: nm,
          snippets: info.snippets.slice(0, 3),
        }),
      });
    }
  }

  // (D) G3: Tasks & Upcoming Calendar Deliverables with L4 Lead-Time Advance Pre-Delivery
  // Stipulated deliverables enter pre-delivery window 2–14 days before deadline and auto-draft 80% ready outputs!
  if (policy.domains.g3_admin) {
    for (const t of tasks) {
      if (!t.due_date || !/^\d{4}-\d{2}-\d{2}$/u.test(String(t.due_date))) continue;
      const dueMs = Date.parse(`${t.due_date}T18:00:00+08:00`);
      const hoursUntil = (dueMs - nowMs) / 3_600_000;
      const lead = classifyDeliverableLeadTime(String(t.title || ""), String(t.note || ""), "deadline");
      const horizonHours = lead.is_deliverable ? Math.max(72, Math.min(336, lead.lead_time_days * 24)) : 72;
      if (hoursUntil < -168 || hoursUntil > horizonHours) continue; // Ignore ancient >7d overdue or beyond lead window
      const daysLeft = Math.max(0, Math.ceil(hoursUntil / 24));
      const artId = `g3-task-l4-${stableHash(`${t.task_id}:${t.due_date}`).slice(0, 10)}`;
      const existingArt = artifacts.find((a: { artifact_id?: string }) => a.artifact_id === artId);
      const isAdvanceDelivery = lead.is_deliverable && hoursUntil > 0;
      const isQuizTask = /(小测|随堂小练|小练|练习卷|巩固练|单元测试|试卷)/u.test(String(t.title || ""));
      const taskDeliverableType = isQuizTask ? "mini_quiz" : "admin_report";
      const adminPol = isQuizTask ? policy.deliverablePolicies.mini_quiz : policy.deliverablePolicies.admin_report;
      const taskOutFmt = isQuizTask ? "pdf" : adminPol.outputFormat;
      candidates.push({
        caseKey: `g3_admin:task:${t.task_id}`,
        domain: isQuizTask ? "g1_lesson" : "g3_admin",
        deliverableType: taskDeliverableType,
        outputFormat: taskOutFmt,
        title: existingArt
          ? `初稿已就绪 · ${t.title}`
          : hoursUntil <= 0
            ? `到期任务 · ${t.title}`
            : isAdvanceDelivery
              ? `待提前准备 · ${t.title}（剩 ${daysLeft} 天）`
              : `即将截止 · ${t.title}`,
        summary: existingArt
          ? `已生成「${lead.deliverable_artifact_hint || t.title}」初稿，可打开核对。`
          : isAdvanceDelivery
            ? `${t.due_date} 截止 · 「${lead.deliverable_artifact_hint || t.title}」`
            : String(t.note || `截止 ${t.due_date}`).slice(0, 100),
        question: existingArt
          ? "打开查看初稿？"
          : "需要现在生成初稿吗？",
        hoursUntilDue: hoursUntil,
        nextWakeupAt: hoursUntil > 12 ? new Date(Math.max(nowMs + 4 * 3_600_000, dueMs - 24 * 3_600_000)).toISOString() : new Date(nowMs + 2 * 3_600_000).toISOString(),
        evidenceIds: [String(t.task_id)],
        studentNames: [],
        taskId: String(t.task_id),
        existingArtifactId: existingArt ? String(existingArt.artifact_id) : null,
        canAutoDraft: lead.is_deliverable && adminPol.mode === "auto_deliver",
        severityBoost: lead.deliverable_tier === "heavy" ? 18 : lead.deliverable_tier === "medium" ? 12 : 6,
        draftPromptContext: lead.is_deliverable
          ? JSON.stringify({
              artifactId: artId,
              deliverableType: taskDeliverableType,
              outputFormat: taskOutFmt,
              deliverableName: String(t.title || ""),
              deadlineDate: String(t.due_date),
              daysLeft,
              deliverableTier: lead.deliverable_tier,
              artifactHint: lead.deliverable_artifact_hint,
              prepChecklist: lead.prep_checklist,
              notes: String(t.note || "").slice(0, 260),
              priorityText: priorityText.slice(0, 200),
              recentReflections: recentReflectionTexts,
              sourceKind: "task",
            })
          : undefined,
      });
    }

    const calEvents = inputs
      .filter((i: { input_kind?: string }) => i.input_kind === "calendar")
      .map((i: { input_id: string; payload?: Record<string, unknown> }) => ({
        inputId: String(i.input_id),
        payload: (i.payload || {}) as Record<string, unknown>,
      }));
    for (const cal of calEvents) {
      const dateStr = String(cal.payload.date || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/u.test(dateStr)) continue;
      const evMs = Date.parse(`${dateStr}T09:00:00+08:00`);
      const hoursUntil = (evMs - nowMs) / 3_600_000;
      const name = String(cal.payload.name || "校历事项");
      const notes = String(cal.payload.notes || "");
      const classified = classifyDeliverableLeadTime(name, notes, String(cal.payload.type || ""));
      const isDeliverable = typeof cal.payload.is_deliverable === "boolean"
        ? cal.payload.is_deliverable
        : classified.is_deliverable;
      const leadDays = typeof cal.payload.lead_time_days === "number" && cal.payload.lead_time_days > 0
        ? Math.min(14, Math.round(cal.payload.lead_time_days))
        : classified.lead_time_days;
      const tier = typeof cal.payload.deliverable_tier === "string" && cal.payload.deliverable_tier !== "none"
        ? cal.payload.deliverable_tier
        : classified.deliverable_tier;
      const artifactHint = typeof cal.payload.deliverable_artifact_hint === "string" && cal.payload.deliverable_artifact_hint.trim()
        ? cal.payload.deliverable_artifact_hint.trim()
        : classified.deliverable_artifact_hint;
      const prepChecklist = Array.isArray(cal.payload.prep_checklist) && cal.payload.prep_checklist.length > 0
        ? cal.payload.prep_checklist.map((x) => String(x)).slice(0, 4)
        : classified.prep_checklist;

      const horizonHours = isDeliverable ? Math.max(72, Math.min(336, leadDays * 24)) : 72;
      if (hoursUntil < 0 || hoursUntil > horizonHours) continue;

      const daysLeft = Math.max(0, Math.ceil(hoursUntil / 24));
      const artId = `g3-cal-l4-${stableHash(`${cal.inputId}:${dateStr}`).slice(0, 10)}`;
      const existingArt = artifacts.find((a: { artifact_id?: string }) => a.artifact_id === artId);

      const adminPolCal = policy.deliverablePolicies.admin_report;
      candidates.push({
        caseKey: `g3_admin:cal:${cal.inputId}:${dateStr}`,
        domain: "g3_admin",
        deliverableType: "admin_report",
        outputFormat: adminPolCal.outputFormat,
        title: existingArt
          ? `初稿已就绪 · ${name}`
          : isDeliverable
            ? `待提前准备 · ${name}（剩 ${daysLeft} 天）`
            : `校历提醒 · ${name}`,
        summary: existingArt
          ? `${dateStr} 到期 · 已生成「${artifactHint || name}」初稿，可打开核对。`
          : isDeliverable
            ? `${dateStr} 截止 · 「${artifactHint || name}」`
            : `${dateStr}（约 ${Math.max(1, Math.round(hoursUntil))} 小时后）${notes ? ` · ${notes.slice(0, 56)}` : ""}`,
        question: existingArt
          ? "打开查看初稿？"
          : isDeliverable
            ? "需要现在生成初稿吗？"
            : "需要准备相关材料吗？",
        hoursUntilDue: hoursUntil,
        nextWakeupAt: new Date(Math.max(nowMs + 3_600_000, evMs - Math.max(12, Math.min(48, leadDays * 8)) * 3_600_000)).toISOString(),
        evidenceIds: [cal.inputId],
        studentNames: [],
        taskId: null,
        existingArtifactId: existingArt ? String(existingArt.artifact_id) : null,
        canAutoDraft: isDeliverable && adminPolCal.mode === "auto_deliver",
        severityBoost: tier === "heavy" ? 18 : tier === "medium" ? 13 : isDeliverable ? 8 : 0,
        draftPromptContext: isDeliverable
          ? JSON.stringify({
              artifactId: artId,
              deliverableType: "admin_report",
              outputFormat: adminPolCal.outputFormat,
              deliverableName: name,
              deadlineDate: dateStr,
              daysLeft,
              deliverableTier: tier,
              artifactHint,
              prepChecklist,
              notes: notes.slice(0, 260),
              priorityText: priorityText.slice(0, 200),
              recentReflections: recentReflectionTexts,
              sourceKind: "calendar",
              calendarInputId: cal.inputId,
            })
          : undefined,
      });
    }
  }

  // (E) G4: End-of-day Lesson Reflection nudge (16:00–20:30 CST when today had classes & no reflection yet)
  if (policy.domains.g4_reflection && bj.hour >= 16 && bj.hour <= 20 && !todayReflectionExists) {
    const todayClasses = inputs
      .filter((i: { input_kind?: string; payload?: Record<string, unknown> }) =>
        i.input_kind === "timetable" && Number(i.payload?.day_of_week) === bj.weekday && !isNonTeachingSupervisionSlot(i.payload || {}, allMemoriesText),
      );
    if (todayClasses.length > 0) {
      candidates.push({
        caseKey: `g4_reflection:${bj.isoDate}`,
        domain: "g4_reflection",
        title: `今日课后 30 秒复盘（${todayClasses.length} 节课）`,
        summary: "趁课堂印象还在，花 30 秒记录今日节奏与薄弱点，明天备课将自动衔接。",
        question: "今天课堂整体节奏和学生掌握度如何？",
        hoursUntilDue: 3,
        nextWakeupAt: new Date(nowMs + 2 * 3_600_000).toISOString(),
        evidenceIds: todayClasses.map((c: { input_id: string }) => String(c.input_id)),
        studentNames: [],
        taskId: null,
        existingArtifactId: null,
        canAutoDraft: false,
      });
    }
  }

  // (F) G5: Parent Communication backlog (pending notes or parent signals, NEVER external_send!)
  if (policy.domains.g5_parent) {
    for (const s of students) {
      const notes = Array.isArray(s.profile?.parent_notes) ? s.profile.parent_notes : [];
      const pendingNote = notes.find((n: unknown) => {
        const txt = typeof n === "string" ? n : String((n as { note?: string })?.note || "");
        return /待补|待反馈|跟进不足|未及时回应|需要主动联系/u.test(txt);
      });
      if (pendingNote) {
        const noteText = typeof pendingNote === "string" ? pendingNote : String((pendingNote as { note?: string })?.note || "");
        const artId = `parent-l4-${bj.isoDate.slice(0, 7)}-${stableHash(String(s.student_id)).slice(0, 8)}`;
        const existingArt = artifacts.find((a: { artifact_id?: string }) => a.artifact_id === artId);
        const parentPol = policy.deliverablePolicies.parent_message;
        candidates.push({
          caseKey: `g5_parent:${s.student_id}:${bj.isoDate.slice(0, 7)}`,
          domain: "g5_parent",
          deliverableType: "parent_message",
          outputFormat: "markdown",
          title: `家长待反馈 · ${s.name}`,
          summary: `${s.name}备注待跟进：${noteText.slice(0, 48)}`,
          question: `先帮你写段发给 ${s.name} 家长的草稿吗？（只写草稿绝不外发）`,
          hoursUntilDue: 36,
          nextWakeupAt: new Date(nowMs + 6 * 3_600_000).toISOString(),
          evidenceIds: [String(s.student_id)],
          studentNames: [String(s.name)],
          taskId: null,
          existingArtifactId: existingArt ? String(existingArt.artifact_id) : null,
          canAutoDraft: parentPol.mode === "auto_deliver",
          severityBoost: 12,
          draftPromptContext: JSON.stringify({
            artifactId: artId,
            deliverableType: "parent_message",
            outputFormat: "markdown",
            studentName: s.name,
            className: s.class_name,
            noteText: noteText.slice(0, 180),
          }),
        });
        break; // At most 1 parent backlog candidate per scan to keep focus calm
      }
    }
  }

  // Also include pending fact reviews as a compact G3/review item if >= 2
  if (pendingFacts.length >= 2) {
    candidates.push({
      caseKey: `g3_admin:facts:${bj.isoDate}`,
      domain: "g3_admin",
      title: `${pendingFacts.length} 条学情事实候选待确认`,
      summary: "课间可集中确认或驳回候选学生观察，确认后将正式进入长期档案。",
      question: "要现在快速过一遍待确认事实吗？",
      hoursUntilDue: 24,
      nextWakeupAt: new Date(nowMs + 4 * 3_600_000).toISOString(),
      evidenceIds: pendingFacts.slice(0, 5).map((f: { fact_id: string }) => String(f.fact_id)),
      studentNames: [],
      taskId: null,
      existingArtifactId: null,
      canAutoDraft: false,
    });
  }

  // 3. Filter through Persistent Ledger (`work_cases`) + Safety Gate + 6-Dim Priority Scoring
  const remainingBudget = () => Math.max(0, policy.dailyModelBudget - policy.usedModelCallsToday);
  const scoredList: Array<{
    candidate: CandidateDraft;
    workCaseId: string;
    fingerprint: string;
    priority: L4PriorityVector;
    action: L4Action;
    priorState: string | null;
    priorArtifactId: string | null;
  }> = [];

  for (const cand of candidates) {
    const wcId = opportunityWorkCaseId(cand.caseKey);
    const prior = existingCases.get(wcId);
    const priorState = prior?.current_state || null;
    const priorArtifactId = typeof prior?.work_case?.artifact_id === "string"
      ? String(prior.work_case.artifact_id)
      : cand.existingArtifactId;

    // Anti-repeat iron law: never re-nag accepted, resolved, dismissed, or active-snooze items!
    if (priorState && ["accepted", "resolved", "dismissed"].includes(priorState)) {
      continue;
    }
    if (priorState === "snoozed") {
      const snoozeUntil = typeof prior?.work_case?.snooze_until === "string" ? Date.parse(prior.work_case.snooze_until) : 0;
      if (Number.isFinite(snoozeUntil) && snoozeUntil > nowMs) {
        continue;
      }
    }

    // Safety policy hard gate (forbids diagnostic labels & external_send)
    const safety = evaluateL4SafetyGate({
      text: `${cand.title} ${cand.summary}`,
      audience: cand.domain === "g5_parent" ? "parent" : "teacher_internal",
      externalSend: false,
      teacherConfirmed: false,
    });
    if (safety.decision === "veto") {
      continue;
    }

    const domainDismissals = policy.recentDismissalsByDomain[cand.domain] || 0;
    const priority = computeL4Priority({
      domain: cand.domain,
      hoursUntilDue: cand.hoursUntilDue,
      evidenceCount: cand.evidenceIds.length,
      studentCount: Math.max(1, cand.studentNames.length),
      severityBoost: cand.severityBoost,
      isQuietHours: policy.quietHoursEnabled && bj.isQuietHours,
      domainDismissals,
      requiresModelCall: cand.canAutoDraft && !priorArtifactId,
      remainingBudget: remainingBudget(),
      dailyBudget: policy.dailyModelBudget,
    });

    const action = decideL4Action({
      domain: cand.domain,
      priority,
      temperatureThreshold: policy.temperatureThreshold,
      alreadyReady: Boolean(priorArtifactId && priorState === "act_draft_ready" && (cand.hoursUntilDue === null || cand.hoursUntilDue > 4)),
      hoursUntilDue: cand.hoursUntilDue,
      hasArtifactDraft: Boolean(priorArtifactId),
      canAutoDraft: cand.canAutoDraft && remainingBudget() > 0 && Boolean(cloudCfg),
    });

    const fingerprint = `sha256:${stableHash(`${cand.caseKey}:${cand.summary}:${priorArtifactId || ""}`)}`;
    scoredList.push({
      candidate: cand,
      workCaseId: wcId,
      fingerprint,
      priority,
      action,
      priorState,
      priorArtifactId,
    });
  }

  scoredList.sort((a, b) => b.priority.score - a.priority.score);

  // 4. Model-Driven Holistic Evaluation + Temperature Gate (Proactive Engine v2!)
  const llmEvaluations = new Map<string, { urgency: number; should_surface: boolean; partner_summary: string; question: string; reason: string }>();
  const topForModel = scoredList.filter((x) => x.priority.score >= 28 || x.candidate.domain === "safety").slice(0, 6);
  const canInvokeLlm =
    Boolean(cloudCfg) &&
    topForModel.length > 0 &&
    remainingBudget() > 0 &&
    (!(policy.quietHoursEnabled && bj.isQuietHours) || topForModel.some((x) => x.candidate.domain === "safety") || params.forceEvaluate === true);

  let modelReason = "";
  if (canInvokeLlm && cloudCfg) {
    try {
      const promptItems = topForModel.map((x) => ({
        case_key: x.candidate.caseKey,
        domain: x.candidate.domain,
        title: x.candidate.title,
        summary: x.candidate.summary,
        algo_score: x.priority.score,
        urgency: x.priority.urgency,
        evidence_count: x.candidate.evidenceIds.length,
        has_draft: Boolean(x.priorArtifactId),
      }));
      const evalPrompt = [
        `你是老师身边的靠谱搭档「小派」。现在是北京时间 ${bj.isoDate} 周${bj.weekday} ${String(bj.hour).padStart(2, "0")}:${String(bj.minute).padStart(2, "0")}。`,
        `老师设定的提醒灵敏度阈值：${policy.temperatureThreshold}（越高越克制，非必要不打扰）。`,
        `请评估下面候选事项，判断是否需要提醒老师。说话铁律：1) partner_summary 必须是 16-34 字大白话（直接说「啥事 + 做好了啥/建议咋办」），禁止官话、禁止「维度/机制/信号/赋能」等黑话；2) question 必须在 8-18 字内，像办公室同事顺口问一句；3) 严禁贴负面标签或宣称已发给家长。`,
        JSON.stringify(promptItems, null, 2),
        `严格输出 JSON：{"should_report":true/false,"reason":"一句话判断","evaluations":[{"case_key":"...","urgency":0-100,"should_surface":true/false,"partner_summary":"16-34字大白话","question":"8-18字顺口问句"}]}`,
      ].join("\n\n");

      const resp = await callL4LlmWithFallback(
        cloudCfg,
        {
          messages: [
            { role: "system", content: "你是说话极简利落的教学搭档小派，只输出合法 JSON。" },
            { role: "user", content: evalPrompt },
          ],
          temperature: 0.25,
          max_tokens: 750,
        },
        22_000,
      );
      policy.usedModelCallsToday += 1;
      if (resp.ok) {
        const parsed = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const rawText = parsed.choices?.[0]?.message?.content?.trim() || "";
        const match = rawText.match(/\{[\s\S]*\}/u);
        if (match) {
          const obj = JSON.parse(match[0]) as {
            reason?: string;
            evaluations?: Array<{
              case_key?: string;
              urgency?: number;
              should_surface?: boolean;
              partner_summary?: string;
              question?: string;
            }>;
          };
          modelReason = typeof obj.reason === "string" ? obj.reason.slice(0, 140) : "";
          for (const ev of Array.isArray(obj.evaluations) ? obj.evaluations : []) {
            if (!ev.case_key) continue;
            const urgencyNum = typeof ev.urgency === "number" && Number.isFinite(ev.urgency)
              ? Math.max(0, Math.min(100, Math.round(ev.urgency)))
              : 50;
            llmEvaluations.set(ev.case_key, {
              urgency: urgencyNum,
              should_surface: ev.should_surface === true,
              partner_summary: sanitizeSensitiveLabeling(String(ev.partner_summary || "")).slice(0, 140),
              question: sanitizeSensitiveLabeling(String(ev.question || "")).slice(0, 90),
              reason: modelReason,
            });
          }
        }
      }
    } catch {
      // Deterministic 6-dim fallback remains active
    }
  }

  // 5. Persist Opportunities to `edupi.work_cases`, Silent Auto-Draft top `act` item, & Deliver Reminders
  const thresholdScore = Math.round(policy.temperatureThreshold * 100);
  let surfacedCount = 0;
  let createdReminders = 0;
  let prepDraftCreated = false;
  let draftsCreatedCount = 0;
  let firstPushPayload: { title: string; body: string; data: Record<string, unknown> } | null = null;
  const newlyPersisted: L4OpportunityRecord[] = [];

  for (const item of scoredList) {
    const llm = llmEvaluations.get(item.candidate.caseKey);
    const effectiveUrgency = item.candidate.domain === "safety"
      ? 100
      : llm
        ? Math.round(item.priority.score * 0.45 + llm.urgency * 0.55)
        : item.priority.score;

    const passesTemperature =
      item.candidate.domain === "safety" ||
      (effectiveUrgency >= thresholdScore && (llm ? llm.should_surface || effectiveUrgency >= thresholdScore + 10 : true));

    let finalState: L4OpportunityState = item.priorArtifactId && item.priorState === "act_draft_ready"
      ? "act_draft_ready"
      : !passesTemperature
        ? item.action === "defer" ? "deferred" : "abstained"
        : item.action === "escalate"
          ? "escalated"
          : item.action === "act"
            ? "act_draft_ready"
            : "ask";

    let artifactId = item.priorArtifactId;
    let displayTitle = item.candidate.title;
    let displaySummary = item.candidate.needsStyleInterview
      ? item.candidate.summary
      : (llm?.partner_summary || item.candidate.summary);
    let generatedFileCard: string | null = null;
    const delivType = item.candidate.deliverableType || null;
    const outputFormat: DeliverableOutputFormat = item.candidate.outputFormat || "markdown";

    // Autonomous background deliverable generation obeying teacher's categorized policy & style spec memory!
    if (
      params.generateDrafts !== false &&
      passesTemperature &&
      item.candidate.canAutoDraft &&
      !item.candidate.needsStyleInterview &&
      !artifactId &&
      draftsCreatedCount < 2 &&
      cloudCfg &&
      remainingBudget() > 0 &&
      item.candidate.draftPromptContext
    ) {
      try {
        const ctxObj = JSON.parse(item.candidate.draftPromptContext) as Record<string, unknown>;
        const targetArtId = String(ctxObj.artifactId || `l4-draft-${stableHash(item.candidate.caseKey).slice(0, 10)}`);
        const spec = delivType ? specByType.get(delivType) : undefined;
        const specLines = spec?.configured
          ? [
              `【必须严格遵守的老师已沟通版式与偏好记忆】`,
              spec.summary,
              spec.sections.length > 0 ? `- 固定栏目：${spec.sections.join(" → ")}` : null,
              spec.layout_rules.length > 0 ? `- 版式规则：${spec.layout_rules.join("；")}` : null,
              spec.custom_notes ? `- 老师特别叮嘱：${spec.custom_notes}` : null,
            ].filter(Boolean).join("\n")
          : "";

        let draftSystem = "你是老师身边的教研搭档小派，直接产出清晰、精炼、拿来就能上课或打印的中文成品（严禁客套话、严禁贴负面标签）。";
        let draftUser = "";
        let draftTitle = `小派已做好 · ${item.candidate.title}`.slice(0, 120);
        const slotLabel = String(ctxObj.slotLabel || item.candidate.title);
        const subjectStr = String(ctxObj.subject || "");
        const classStr = String(ctxObj.className || "");

        if (item.candidate.domain === "g1_prep" && delivType === "ppt_deck" && outputFormat === "pptx") {
          draftTitle = `PPT 课件 · ${slotLabel}`.slice(0, 120);
          draftSystem = "你是中学课件设计搭档小派，只输出合法 JSON，严禁输出 JSON 以外任何文字。每页文字克制精炼、适合教室大屏阅读。";
          draftUser = [
            `请为「${slotLabel}」设计一份 6-8 页可直接上课的 16:9 教学 PPT JSON：`,
            ctxObj.priorityText ? `- 本周重点：${String(ctxObj.priorityText)}` : null,
            Array.isArray(ctxObj.recentReflections) && ctxObj.recentReflections.length > 0
              ? `- 近期反思衔接：${ctxObj.recentReflections.join("；")}`
              : null,
            specLines || "- 默认风格：每页不超过 3-4 条短要点，含导入、核心探究、随堂小测、总结页与教师讲稿备注。",
            `严格输出 JSON：{"title":"课件主标题","subtitle":"年级学科课时","slides":[{"layout":"bullets|section|two_column|quiz","title":"页标题","bullets":["短要点1","短要点2"],"callout":"可选金句/提示","notes":"简洁讲台口述备注"}]}`,
          ].filter(Boolean).join("\n");
        } else if (item.candidate.domain === "g1_prep") {
          const typeLabel = delivType ? DELIVERABLE_CATALOG_MAP[delivType].label : "备课成品";
          draftTitle = `${typeLabel} · ${slotLabel}`.slice(0, 120);
          const typeRequirement =
            delivType === "study_guide"
              ? `请生成一份可直接打印给学生使用的导学案（含：1. 学习目标；2. 3分钟课前预习；3. 课堂核心探究填空/例题；4. 分层训练 A基础/B变式/C拓展）。最后用单独一行 \`===参考答案===\` 分隔并给出核对后的简明答案与解析。`
              : delivType === "mini_quiz"
                ? `请生成一份 5–8 分钟随堂小练/出口条（3–4 题：2 基础 + 1 变式 + 1 选做拓展，题干清楚留作答空）。最后用单独一行 \`===参考答案===\` 分隔并给出逐步核对后的标准答案与常见错因。`
                : delivType === "ppt_deck"
                  ? `请生成一份 6–8 页教学 PPT 逐页大纲（每页注明标题、≤30字大屏要点、课堂互动/提问与讲台口述备注）。`
                  : `请生成一份简洁好用的 40 分钟教案（含：重难点、40分钟环节时长表、关键追问句、板书设计、2道核对过答案的随堂检测）。`;
          draftUser = [
            `课节：${slotLabel}`,
            ctxObj.priorityText ? `本周重点：${String(ctxObj.priorityText)}` : null,
            Array.isArray(ctxObj.recentReflections) && ctxObj.recentReflections.length > 0
              ? `近期反思：${ctxObj.recentReflections.join("；")}`
              : null,
            specLines || null,
            typeRequirement,
            `控制在 850 字以内，直给干货，不要写任何开场客套或结语。`,
          ].filter(Boolean).join("\n");
        } else if (item.candidate.domain === "g2_followup") {
          draftTitle = `学生跟进单 · ${String(ctxObj.studentName || "")}`.slice(0, 120);
          draftUser = [
            `为学生「${String(ctxObj.studentName || "")}」生成一份 10 分钟课后跟进与微练习单（教师内部用，严禁贴标签）：`,
            `- 观察依据：${Array.isArray(ctxObj.snippets) ? ctxObj.snippets.join("；") : item.candidate.summary}`,
            specLines || null,
            `包含：1) 现象核对；2) 2 道针对性微练习（含核对答案）；3) 下次课复查标准。控制在 450 字内，直接给正文。`,
          ].filter(Boolean).join("\n");
        } else if (item.candidate.domain === "g3_admin") {
          const delivName = String(ctxObj.deliverableName || item.candidate.title);
          const deadlineDate = String(ctxObj.deadlineDate || "");
          draftSystem = "你是老师身边的交付搭档小派，提前写好 80% 可直接修改提交的中文正式文档（严禁编造数据，需补处写【待核对：...】）。";
          draftTitle = `提前备好 · ${delivName}`.slice(0, 120);
          draftUser = [
            `事项：「${delivName}」（截止 ${deadlineDate}，剩 ${String(ctxObj.daysLeft ?? "")} 天）`,
            ctxObj.artifactHint ? `目标产物：${String(ctxObj.artifactHint)}` : null,
            ctxObj.notes ? `原始要求：${String(ctxObj.notes)}` : null,
            ctxObj.priorityText ? `本周重点：${String(ctxObj.priorityText)}` : null,
            specLines || null,
            `输出：1) 可直接改交的核心正文；2) 提交前 3 项核对点。控制在 850 字内，无客套。`,
          ].filter(Boolean).join("\n");
        } else if (item.candidate.domain === "g5_parent") {
          draftSystem = "你是家校沟通搭档小派，写出温和、说人话、有具体事实支撑、可直接复制微调的微信草稿（绝不自动外发）。";
          draftTitle = `家长沟通草稿 · ${String(ctxObj.studentName || "")}`.slice(0, 120);
          draftUser = [
            `为「${String(ctxObj.studentName || "")}（${String(ctxObj.className || "本班")}）」起草一段微信草稿（120-200字，先肯定一点具体表现 → 客观说需配合的小事 → 礼貌收尾，绝不官话）：`,
            `- 档案背景：${String(ctxObj.noteText || item.candidate.summary)}`,
            specLines || null,
          ].filter(Boolean).join("\n");
        }

        if (draftUser) {
          const dResp = await callL4LlmWithFallback(
            cloudCfg,
            {
              messages: [
                { role: "system", content: draftSystem },
                { role: "user", content: draftUser },
              ],
              max_tokens: 1350,
              temperature: 0.3,
            },
            25_000,
          );
          policy.usedModelCallsToday += 1;
          if (dResp.ok) {
            const dp = (await dResp.json()) as { choices?: Array<{ message?: { content?: string } }> };
            const rawOut = sanitizeSensitiveLabeling((dp.choices?.[0]?.message?.content || "").trim());
            let finalMarkdown = rawOut;
            let materialIdFromStudio: string | null = null;
            let actualFormat: DeliverableOutputFormat = "markdown";

            // Render real .pptx or .docx via WorkClaw edupi-doc-studio when authorized!
            if (rawOut.length >= 40 && delivType === "ppt_deck" && outputFormat === "pptx") {
              try {
                const jsonMatch = rawOut.match(/\{[\s\S]*\}/u);
                const parsedSlides = jsonMatch
                  ? (JSON.parse(jsonMatch[0]) as { title?: string; subtitle?: string; slides?: Array<Record<string, unknown>> })
                  : null;
                if (parsedSlides && Array.isArray(parsedSlides.slides) && parsedSlides.slides.length >= 2) {
                  const rawTheme = spec?.style_theme || "warm_editorial";
                  const validTheme =
                    rawTheme === "academy_navy" || rawTheme === "forest_chalk" || rawTheme === "warm_editorial"
                      ? rawTheme
                      : "warm_editorial";
                  const studioRes = await callDocStudio(
                    "/generate/pptx",
                    {
                      workspace_id: workspaceId,
                      title: String(parsedSlides.title || draftTitle).slice(0, 100),
                      subtitle: String(parsedSlides.subtitle || slotLabel).slice(0, 120),
                      theme: validTheme,
                      slides: parsedSlides.slides.slice(0, 12),
                      subject: subjectStr || undefined,
                      class_name: classStr || undefined,
                    },
                    22_000,
                  );
                  const outlineMd = [
                    `# ${String(parsedSlides.title || draftTitle)}`,
                    parsedSlides.subtitle ? `> ${String(parsedSlides.subtitle)}` : "",
                    "",
                    ...parsedSlides.slides.map((s, idx) => {
                      const bullets = Array.isArray(s.bullets) ? s.bullets.map((b) => `- ${String(b)}`).join("\n") : "";
                      const notes = typeof s.notes === "string" && s.notes.trim() ? `\n> 讲稿：${s.notes.trim()}` : "";
                      return `### 第 ${idx + 1} 页 · ${String(s.title || "要点")}\n${bullets}${notes}`;
                    }),
                  ].filter(Boolean).join("\n\n");
                  if (studioRes.ok !== false && typeof studioRes.markdown_card === "string") {
                    generatedFileCard = studioRes.markdown_card;
                    materialIdFromStudio = typeof studioRes.material_id === "string" ? studioRes.material_id : null;
                    actualFormat = "pptx";
                    finalMarkdown = `${studioRes.markdown_card}\n\n${outlineMd}`;
                  } else {
                    finalMarkdown = outlineMd;
                  }
                }
              } catch {
                // Keep raw markdown fallback
              }
            } else if (rawOut.length >= 40 && outputFormat === "docx") {
              try {
                const splitParts = rawOut.split(/===参考答案===/u);
                const mainBody = (splitParts[0] || rawOut).trim();
                const ansBody = splitParts.length > 1 ? splitParts.slice(1).join("\n").trim() : undefined;
                const studioRes = await callDocStudio(
                  "/generate/docx",
                  {
                    workspace_id: workspaceId,
                    title: draftTitle,
                    subtitle: slotLabel,
                    include_exam_header: delivType === "mini_quiz",
                    content_markdown: mainBody,
                    ...(ansBody ? { answer_key: ansBody } : {}),
                    subject: subjectStr || undefined,
                    class_name: classStr || undefined,
                  },
                  22_000,
                );
                if (studioRes.ok !== false && typeof studioRes.markdown_card === "string") {
                  generatedFileCard = studioRes.markdown_card;
                  materialIdFromStudio = typeof studioRes.material_id === "string" ? studioRes.material_id : null;
                  actualFormat = "docx";
                  finalMarkdown = `${studioRes.markdown_card}\n\n${rawOut.replace(/===参考答案===/gu, "\n---\n### 参考答案与解析\n")}`;
                }
              } catch {
                // Keep markdown fallback cleanly
              }
            }

            if (finalMarkdown.length >= 40) {
              await adminDb.from("artifacts").upsert(
                {
                  workspace_id: workspaceId,
                  artifact_id: targetArtId,
                  title: draftTitle,
                  relative_path: `artifacts/${targetArtId}.md`,
                  origin: "preparation",
                  access: "editable",
                  size_bytes: new TextEncoder().encode(finalMarkdown).byteLength,
                  revision: 1,
                  artifact: {
                    content: finalMarkdown,
                    format: actualFormat,
                    deliverable_type: delivType,
                    file_card: generatedFileCard,
                    material_id: materialIdFromStudio,
                    style_spec_used: Boolean(spec?.configured),
                    source: item.candidate.domain === "g3_admin" ? "l4_pre_delivery" : "l4_core_engine",
                    domain: item.candidate.domain,
                    evidence_ids: item.candidate.evidenceIds,
                    ...(item.candidate.domain === "g3_admin"
                      ? {
                          pre_delivery: true,
                          deadline_date: ctxObj.deadlineDate || null,
                          lead_days_remaining: ctxObj.daysLeft ?? null,
                          deliverable_tier: ctxObj.deliverableTier || null,
                        }
                      : {}),
                  },
                  external_send: false,
                  updated_at: bj.nowIso,
                },
                { onConflict: "workspace_id,artifact_id" },
              );
              artifactId = targetArtId;
              prepDraftCreated = true;
              draftsCreatedCount += 1;
              finalState = "act_draft_ready";
              const fmtTag = actualFormat === "pptx" ? "PPT 课件" : actualFormat === "docx" ? "Word 文档" : "成品";
              if (item.candidate.domain === "g3_admin") {
                const delivName = String(ctxObj.deliverableName || item.candidate.title);
                displayTitle = `已备好${fmtTag} · ${delivName}`;
                displaySummary = `距截止剩 ${String(ctxObj.daysLeft ?? "")} 天，已生成 ${fmtTag} 初稿。`;
              } else if (item.candidate.domain === "g1_prep" && delivType) {
                const meta = DELIVERABLE_CATALOG_MAP[delivType];
                displayTitle = `已做好${meta.label} · ${slotLabel}`;
                displaySummary = spec?.configured
                  ? `已按你的版式做好${fmtTag}并存入材料库，点开即可预览或发微信。`
                  : `已提前做好${fmtTag}存入材料库，点开可预览或微调版式并记住。`;
              }
            }
          }
        }
      } catch {
        if (finalState === "act_draft_ready" && !artifactId) {
          finalState = "ask";
        }
      }
    }
    if (finalState === "act_draft_ready" && !artifactId) {
      finalState = "ask";
    }

    const record: L4OpportunityRecord = {
      work_case_id: item.workCaseId,
      case_key: item.candidate.caseKey,
      domain: item.candidate.domain,
      deliverable_type: delivType,
      output_format: outputFormat,
      needs_style_interview: item.candidate.needsStyleInterview === true,
      file_card: generatedFileCard,
      title: displayTitle,
      summary: item.candidate.summary,
      partner_summary: displaySummary,
      question: item.candidate.needsStyleInterview ? item.candidate.question : (llm?.question || item.candidate.question),
      action: item.candidate.needsStyleInterview ? "ask" : item.action,
      state: item.candidate.needsStyleInterview ? "ask" : finalState,
      priority: { ...item.priority, score: effectiveUrgency },
      llm_urgency: llm?.urgency ?? null,
      llm_reason: llm?.reason || modelReason || null,
      evidence_ids: item.candidate.evidenceIds,
      student_names: item.candidate.studentNames,
      artifact_id: artifactId,
      task_id: item.candidate.taskId,
      next_wakeup_at: item.candidate.nextWakeupAt,
      snooze_until: null,
      fingerprint: item.fingerprint,
      requires_teacher_review: true,
      external_send: false,
      updated_at: bj.nowIso,
    };

    await adminDb.from("work_cases").upsert(
      {
        workspace_id: workspaceId,
        work_case_id: record.work_case_id,
        task_id: record.task_id,
        current_state: record.state,
        revision: 1,
        work_case: record,
        external_send: false,
        deleted_at: null,
        updated_at: bj.nowIso,
      },
      { onConflict: "workspace_id,work_case_id" },
    );
    newlyPersisted.push(record);

    if (["act_draft_ready", "escalated", "ask"].includes(record.state)) {
      surfacedCount += 1;
      // Write deduplicated reminder notification for high-priority surfaced opportunities
      if (record.state === "escalated" || record.state === "act_draft_ready") {
        const dedupeKey = `l4-v2:${record.work_case_id}:${bj.isoDate}`;
        const reminderId = `rem-l4-${stableHash(`${dedupeKey}:${nowMs}`).slice(0, 12)}`;
        const remTitle = record.artifact_id ? `已为你备好：${record.title}` : record.title;
        const { data: insRem } = await adminDb
          .from("reminder_notifications")
          .upsert(
            {
              workspace_id: workspaceId,
              reminder_id: reminderId,
              task_id: record.task_id,
              title: remTitle.slice(0, 180),
              body: record.partner_summary.slice(0, 380),
              due_at: record.next_wakeup_at,
              dedupe_key: dedupeKey,
            },
            { onConflict: "workspace_id,dedupe_key", ignoreDuplicates: true },
          )
          .select("reminder_id")
          .maybeSingle();
        if (insRem?.reminder_id) {
          createdReminders += 1;
          if (!firstPushPayload) {
            firstPushPayload = {
              title: remTitle,
              body: record.partner_summary,
              data: {
                source: "edupi_l4_core",
                work_case_id: record.work_case_id,
                artifact_id: record.artifact_id || undefined,
              },
            };
          }
        }
      }
    }
  }

  policy.lastScanAt = bj.nowIso;
  await saveL4Policy(adminDb, workspaceId, policy);

  let pushedDevices = 0;
  if (params.sendPushFn && firstPushPayload) {
    pushedDevices = await params.sendPushFn(
      firstPushPayload.title,
      firstPushPayload.body,
      firstPushPayload.data,
    );
  }

  return {
    workspace_id: workspaceId,
    evaluated: scoredList.length,
    surfaced: surfacedCount,
    created_reminders: createdReminders,
    prep_draft_created: prepDraftCreated,
    pushed_devices: pushedDevices,
    used_model_calls: policy.usedModelCallsToday,
    daily_budget: policy.dailyModelBudget,
    temperature_threshold: policy.temperatureThreshold,
    model_reason: modelReason || null,
    opportunities: newlyPersisted.filter((x) => ["act_draft_ready", "escalated", "ask"].includes(x.state)),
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
  const validEvidencePool = new Set<string>([
    ...subState.signals.map((s) => s.memory_id),
    ...events.map((e: { event_id: string }) => String(e.event_id)),
    ...memories.map((m: { memory_id: string }) => String(m.memory_id)),
  ]);

  const candidateInsights: Array<{ content: string; evidence_ids: string[]; confidence: number; related: string[] }> = [];

  // Model-assisted dream consolidation when budget allows and signals/events exist
  if (
    cloudCfg &&
    policy.usedModelCallsToday < policy.dailyModelBudget &&
    (subState.signals.length > 0 || events.length >= 2)
  ) {
    try {
      const prompt = [
        `你是老师身边的教学搭档小派。请翻看下面近期课堂记录与学情，挑出 0–3 条真正值得提醒老师的发现。`,
        `铁律：1) 没明显规律就返回空数组，不硬凑；2) 每条必须引用下面真实 id；3) 用 18-45 字大白话直接说具体现象与动作（例如「小王连续三次应用题漏写单位，下节课可抽问一次」），禁止说「弱信号/维度/模式/跨天洞察」等抽象黑话，严禁贴负面标签。`,
        `【近期记录】\n${subState.signals.slice(0, 12).map((s) => `- (${s.memory_id}, ${s.strength}次) ${s.content}`).join("\n") || "无"}`,
        `【学生观察】\n${events.slice(0, 12).map((e: { event_id: string; student_labels?: string[]; summary?: string }) => `- (${e.event_id}) ${(e.student_labels || []).join("、")}: ${String(e.summary || "").slice(0, 80)}`).join("\n") || "无"}`,
        `【近期记忆与学情】\n${memories.filter((m: { memory?: Record<string, unknown> }) => m.memory?.kind !== "l4_policy" && m.memory?.kind !== "subconscious_signal" && m.memory?.kind !== "deliverable_preference" && m.memory?.kind !== "core_v2_anticipatory_prefs").slice(0, 10).map((m: { memory_id: string; content?: string }) => `- (${m.memory_id}) ${String(m.content || "").slice(0, 90)}`).join("\n") || "无"}`,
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
      // Fall through to deterministic promotion below
    }
  }

  // Deterministic promotion for strong recurring signals (strength >= 3)
  for (const sig of subState.signals) {
    if (sig.strength < 3) continue;
    const safety = evaluateL4SafetyGate({ text: sig.content, audience: "teacher_internal", externalSend: false });
    if (safety.decision === "veto") continue;
    const evs = Array.from(new Set([sig.memory_id, ...sig.evidence_ids])).filter((id) => validEvidencePool.has(id));
    if (evs.length === 0) continue;
    candidateInsights.push({
      content: `连续 ${sig.strength} 次观察到同类信号：${sig.content}`,
      evidence_ids: evs.slice(0, 6),
      confidence: Math.min(0.92, 0.68 + sig.strength * 0.05),
      related: sig.related,
    });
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
  const [policy, subState, casesRes, deliverableSpecs] = await Promise.all([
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
  ]);

  const nowMs = Date.now();
  const opportunities: L4OpportunityRecord[] = [];
  for (const row of Array.isArray(casesRes.data) ? casesRes.data : []) {
    const wc = (row.work_case && typeof row.work_case === "object" ? row.work_case : null) as L4OpportunityRecord | null;
    if (!wc || !wc.work_case_id) continue;
    const state = String(row.current_state || wc.state) as L4OpportunityState;
    if (["accepted", "resolved", "dismissed", "abstained"].includes(state)) continue;
    if (state === "snoozed" && wc.snooze_until && Date.parse(wc.snooze_until) > nowMs) continue;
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

  // Feedback-driven next-cycle adaptation: dismissals raise domain interruptionCost, accepts lower it!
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
